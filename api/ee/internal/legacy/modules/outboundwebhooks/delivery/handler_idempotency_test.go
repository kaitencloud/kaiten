package delivery

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/entitlementcheck"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/inbox"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/cdc"
	"github.com/kaitencloud/kaiten/api/pkg/debezium"
	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	svix "github.com/svix/svix-webhooks/go"
)

func TestIdempotentBillingSurvivesRetryAndSplitFallback(t *testing.T) {
	for _, scenario := range []struct {
		name, failAt string
	}{
		{"lost debit response", "debit"},
		{"lost provider response", "send"},
		{"failed post-send inbox write", "receipt"},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			envelope := keyedEnvelope(time.Now().Add(-time.Minute))
			event, err := debezium.Parse(envelope)
			require.NoError(t, err)

			var mu sync.Mutex
			var debitKeys []string
			charged := 0
			meter := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				mu.Lock()
				defer mu.Unlock()
				assert.Equal(t, "/instances/org-1/entitlements/webhooks/usage", r.URL.Path)
				assert.Equal(t, "Bearer fixture-meter", r.Header.Get("Authorization"))
				var report struct {
					Value struct{ Value float64 } `json:"value"`
				}
				assert.NoError(t, json.NewDecoder(r.Body).Decode(&report))
				assert.Equal(t, float64(1), report.Value.Value, "never refund an unresolved send")
				key := r.Header.Get("Idempotency-Key")
				if len(debitKeys) == 0 || debitKeys[0] != key {
					charged++
				}
				debitKeys = append(debitKeys, key)
				w.Header().Set("Content-Type", "application/json")
				if len(debitKeys) == 1 && scenario.failAt == "debit" {
					// The ledger committed; the caller did not get the answer.
					http.Error(w, "lost debit response", http.StatusGatewayTimeout)
					return
				}
				_ = json.NewEncoder(w).Encode(map[string]any{"transactionId": key})
			}))
			t.Cleanup(meter.Close)
			tokenFile := filepath.Join(t.TempDir(), "token")
			require.NoError(t, os.WriteFile(tokenFile, []byte("fixture-meter"), 0o600))

			var sendKeys []string
			var lookups int
			provider := stubIdempotentProvider(t, func(w http.ResponseWriter, r *http.Request) {
				mu.Lock()
				defer mu.Unlock()
				if r.Method == http.MethodGet {
					lookups++
					assert.Equal(t, "/api/v1/app/org-1/msg/evt-1", r.URL.Path)
					assert.Equal(t, "false", r.URL.Query().Get("with_content"))
					_ = json.NewEncoder(w).Encode(map[string]string{"id": "msg-1", "eventId": event.ID, "eventType": event.EventType})
					return
				}
				var message struct {
					EventID string `json:"eventId"`
				}
				assert.NoError(t, json.NewDecoder(r.Body).Decode(&message))
				assert.Equal(t, event.ID, message.EventID)
				sendKeys = append(sendKeys, r.Header.Get("Idempotency-Key"))
				if len(sendKeys) == 1 && scenario.failAt == "send" {
					http.Error(w, "lost send response", http.StatusGatewayTimeout)
					return
				}
				if len(sendKeys) > 1 {
					// A message with this EventId already exists. Confirm it
					// rather than refunding as if this were a failed send.
					w.WriteHeader(http.StatusConflict)
					_, _ = w.Write([]byte(`{"code":"conflict","detail":"event ID already exists"}`))
					return
				}
				w.WriteHeader(http.StatusCreated)
				_, _ = w.Write([]byte(acceptedBody))
			})

			store := &fakeCheckpointInbox{}
			if scenario.failAt == "receipt" {
				store.markErr = errors.New("receipt database down")
			}
			checker, err := entitlementcheck.New(meter.URL, tokenFile)
			require.NoError(t, err)
			unified := NewIdempotentHandler(provider, store, checker)
			require.Error(t, unified.Consume(t.Context(), event))
			require.Zero(t, store.marked)

			// Restore the split adapter with a fresh process-local checker.
			// It sees the same meter, provider and historical SaaS inbox.
			store.markErr = nil
			checker, err = entitlementcheck.New(meter.URL, tokenFile)
			require.NoError(t, err)
			fallback := NewIdempotentHandler(provider, store, checker)
			app := fiber.New()
			subscription := RegisterSubscriber(app.Group("/dapr"), fallback)
			require.Equal(t, cdc.DeadLetterTopic, subscription.DeadLetterTopic)
			require.Equal(t, "SUCCESS", postEvent(t, app, envelope)["status"])
			require.Equal(t, 1, store.marked)

			mu.Lock()
			defer mu.Unlock()
			require.Equal(t, 1, charged)
			debit := entitlementcheck.WebhookEventKey("debit", event.OrganizationID, event.ID)
			require.Equal(t, []string{debit, debit}, debitKeys)
			send := entitlementcheck.WebhookEventKey("send", event.OrganizationID, event.ID)
			if scenario.failAt == "debit" {
				require.Equal(t, []string{send}, sendKeys)
				require.Zero(t, lookups)
			} else {
				require.Equal(t, []string{send, send}, sendKeys)
				require.Equal(t, 1, lookups)
			}
		})
	}
}

func TestIdempotentBillingLeavesUnconfirmedProviderOutcomesForReconciliation(t *testing.T) {
	event, err := debezium.Parse(keyedEnvelope(time.Now().Add(-time.Minute)))
	require.NoError(t, err)
	for _, status := range []int{http.StatusUnprocessableEntity, http.StatusConflict} {
		t.Run(http.StatusText(status), func(t *testing.T) {
			provider := stubIdempotentProvider(t, func(w http.ResponseWriter, r *http.Request) {
				if r.Method == http.MethodGet {
					// A conflict is not proof for this event: the response
					// does not match the original event identity.
					_, _ = w.Write([]byte(acceptedBody))
					return
				}
				w.WriteHeader(status)
				_, _ = w.Write([]byte(`{"detail":"synthetic rejection"}`))
			})
			quota := keyedQuotaStub{allowing()}
			store := &fakeCheckpointInbox{}
			h := NewIdempotentHandler(provider, store, quota)
			require.Error(t, h.Consume(t.Context(), event))
			require.Zero(t, store.marked)
			require.Equal(t, []float64{1}, quota.deltas, "do not refund or acknowledge without a verified outcome")
		})
	}
}

func TestAllowedOverLimitDecisionSurvivesSplitFallback(t *testing.T) {
	envelope := keyedEnvelope(time.Now().Add(-time.Minute))
	event, err := debezium.Parse(envelope)
	require.NoError(t, err)
	var calls atomic.Int32
	provider := stubIdempotentProvider(t, func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		w.WriteHeader(http.StatusCreated)
		_, _ = w.Write([]byte(acceptedBody))
	})
	store := &fakeCheckpointInbox{fakeInbox: fakeInbox{markErr: errors.New("receipt connection lost")}}
	first := keyedQuotaStub{&fakeQuota{consumeErr: sdk.ErrThresholdExceeded, granted: true}}
	unified := NewIdempotentHandler(provider, store, first)
	require.Error(t, unified.Consume(t.Context(), event), "no delivery receipt yet")
	require.EqualValues(t, 1, calls.Load())
	require.Len(t, first.orgs, 1)
	require.Empty(t, first.deltas)
	require.Zero(t, store.marked, "usage marker is not the delivery receipt")
	require.Equal(t, map[inbox.Message]bool{{
		OrganizationID: event.OrganizationID, Source: overLimitSource, MessageID: event.ID,
	}: true}, store.checkpoints)

	// A fresh handler sees the same SaaS inbox after rollback. Even though
	// the allowance now has room, it must not spend it for this event again.
	store.markErr = nil
	second := keyedQuotaStub{&fakeQuota{granted: false}}
	split := NewIdempotentHandler(provider, store, second)
	app := fiber.New()
	RegisterSubscriber(app.Group("/dapr"), split)
	require.Equal(t, "RETRY", postEvent(t, app, envelope)["status"], "the usage decision cannot authorize a revoked grant")
	require.EqualValues(t, 1, calls.Load())
	require.Zero(t, store.marked)
	second.granted = true
	require.Equal(t, "SUCCESS", postEvent(t, app, envelope)["status"])
	require.EqualValues(t, 2, calls.Load(), "delivery was retried with the provider key")
	require.Empty(t, second.orgs, "retained decision bypasses further metering")
	require.Empty(t, second.deltas)
	require.Equal(t, 1, store.marked)
}

func TestAllowedOverLimitSendRequiresSavedUsageDecision(t *testing.T) {
	event, err := debezium.Parse(keyedEnvelope(time.Now().Add(-time.Minute)))
	require.NoError(t, err)
	store := &fakeCheckpointInbox{checkpointErr: errors.New("usage marker could not commit")}
	quota := keyedQuotaStub{&fakeQuota{consumeErr: sdk.ErrThresholdExceeded, granted: true}}
	h := NewIdempotentHandler(nil, store, quota) // a provider call fails this test
	require.Error(t, h.Consume(t.Context(), event))
	require.Len(t, quota.orgs, 1)
	require.Empty(t, store.checkpoints)
	require.Zero(t, store.marked)
}

type fakeCheckpointInbox struct {
	fakeInbox
	checkpoints   map[inbox.Message]bool
	checkpointErr error
}

func (f *fakeCheckpointInbox) Checkpoint(_ context.Context, message inbox.Message, decide func() bool) (bool, error) {
	if f.checkpoints[message] {
		return true, nil
	}
	remember := decide()
	if f.checkpointErr != nil {
		return false, f.checkpointErr
	}
	if remember {
		if f.checkpoints == nil {
			f.checkpoints = make(map[inbox.Message]bool)
		}
		f.checkpoints[message] = true
	}
	return remember, nil
}

type keyedQuotaStub struct{ *fakeQuota }

func (q keyedQuotaStub) ConsumeWebhookEvent(ctx context.Context, org, _ string) error {
	return q.Consume(ctx, org, EntitlementSlug)
}

func (q keyedQuotaStub) GrantedForReplay(ctx context.Context, org, slug string) (bool, error) {
	return q.Granted(ctx, org, slug)
}

func TestIdempotentBillingDoesNotReplayExpiredEvents(t *testing.T) {
	event, err := debezium.Parse(keyedEnvelope(time.Now().Add(-13 * time.Hour)))
	require.NoError(t, err)
	quota := keyedQuotaStub{allowing()}
	h := NewIdempotentHandler(nil, &fakeCheckpointInbox{}, quota)
	require.Error(t, h.Consume(t.Context(), event))
	require.Empty(t, quota.deltas, "an expired event must not reach the meter")
}

func keyedEnvelope(occurredAt time.Time) []byte {
	return cdcEnvelope(map[string]any{
		"id": "evt-1", "organization_id": "org-1", "event_type": "com.kaiten.customer.v1.created",
		"event_name": "customer.created", "occurred_at": occurredAt.UTC(), "data": `{"id":"cust-1"}`,
	})
}

func stubIdempotentProvider(t *testing.T, answer http.HandlerFunc) *svix.Svix {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		answer(w, r)
	}))
	t.Cleanup(srv.Close)
	u, err := url.Parse(srv.URL)
	require.NoError(t, err)
	client, err := svix.New("fixture-provider", &svix.SvixOptions{ServerUrl: u, RetrySchedule: &[]time.Duration{}})
	require.NoError(t, err)
	return client
}
