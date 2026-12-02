package delivery

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"

	otelfiber "github.com/gofiber/contrib/v3/otel"
	"github.com/gofiber/fiber/v3"
	"github.com/kaitencloud/kaiten/api/pkg/debezium"
	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	svix "github.com/svix/svix-webhooks/go"
	"go.opentelemetry.io/otel/attribute"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/sdk/trace/tracetest"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/entitlementcheck"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/inbox"
)

// The first three cases -- an unparsable CDC envelope, an empty event id, and
// data that fails a second-level JSON decode -- all return DROP before
// Handle ever touches h.svixClient or h.inbox (see debezium.Parse/ParseData
// call sites and the inbox dedup check in handler.go), so a Handler with a
// nil client and nil inbox store is safe to exercise them directly. The rest
// drive a Svix client pointed at an httptest server and a fake inbox, because
// what they check is the ordering between the two: the event is recorded as
// processed only once Svix has accepted it.

// fakeInbox records the calls Handle makes against the inbox, so a test can
// assert that a failed delivery left the event unrecorded.
type fakeInbox struct {
	alreadyProcessed bool
	readErr          error
	markErr          error
	marked           int
}

func (f *fakeInbox) AlreadyProcessed(_ context.Context, _ inbox.Message) (bool, error) {
	return f.alreadyProcessed, f.readErr
}

func (f *fakeInbox) MarkProcessed(_ context.Context, _ inbox.Message) (bool, error) {
	if f.markErr != nil {
		return false, f.markErr
	}
	f.marked++
	return true, nil
}

// fakeQuota answers every Consume with consumeErr and records the delta of every
// report, so a test can assert what was spent and what was given back.
type fakeQuota struct {
	consumeErr error
	granted    bool
	grantErr   error
	deltas     []float64
	orgs       []string
}

func (f *fakeQuota) Consume(_ context.Context, organizationID, entitlementSlug string) error {
	f.orgs = append(f.orgs, organizationID+"/"+entitlementSlug)
	if f.consumeErr != nil {
		return f.consumeErr
	}
	f.deltas = append(f.deltas, 1)
	return nil
}

func (f *fakeQuota) Release(ctx context.Context, _, _ string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	f.deltas = append(f.deltas, -1)
	return nil
}

func (f *fakeQuota) Granted(_ context.Context, _, _ string) (bool, error) {
	return f.granted, f.grantErr
}

func allowing() *fakeQuota { return &fakeQuota{granted: true} }

// overAllowance is a licence whose month's allowance is used up, overage included:
// Core refuses to count the next event.
func overAllowance() *fakeQuota {
	return &fakeQuota{consumeErr: fmt.Errorf("report: %w", sdk.ErrThresholdExceeded), granted: true}
}

func newTestApp(h *Handler) *fiber.App {
	app := fiber.New()
	app.Post("/dapr"+Route, h.Handle)
	return app
}

// svixRecorder is a stand-in Svix API that answers every message create the
// same way and remembers what it was asked to send.
type svixRecorder struct {
	client *svix.Svix

	calls    int
	eventIDs []string
}

// givenSvixAnswering starts a fake Svix that responds to every message create
// with status and body. The client's retry schedule is emptied so a 5xx costs
// exactly one request, which is what makes calls assertable.
func givenSvixAnswering(t *testing.T, status int, body string) *svixRecorder {
	t.Helper()

	recorder := &svixRecorder{}

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		recorder.calls++

		var messageIn struct {
			EventID *string `json:"eventId"`
		}
		if err := json.NewDecoder(r.Body).Decode(&messageIn); err == nil && messageIn.EventID != nil {
			recorder.eventIDs = append(recorder.eventIDs, *messageIn.EventID)
		}

		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(server.Close)

	serverURL, err := url.Parse(server.URL)
	require.NoError(t, err)

	client, err := svix.New("testsk", &svix.SvixOptions{
		ServerUrl:     serverURL,
		RetrySchedule: &[]time.Duration{},
	})
	require.NoError(t, err)

	recorder.client = client

	return recorder
}

// acceptedBody is what Svix answers a successful message create with.
const acceptedBody = `{"id":"msg_1","eventType":"com.kaiten.customer.v1.created","payload":{},"timestamp":"2026-01-01T00:00:00Z"}`

func customerCreatedEnvelope() []byte {
	return cdcEnvelope(map[string]any{
		"id":              "evt-1",
		"organization_id": "org-1",
		"event_name":      "customer.created",
		"event_type":      "com.kaiten.customer.v1.created",
		"data":            `{"id":"cust-1"}`,
	})
}

func postEvent(t *testing.T, app *fiber.App, body []byte) map[string]string {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/dapr"+Route, bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")

	resp, err := app.Test(req)
	require.NoError(t, err)
	require.Equal(t, http.StatusOK, resp.StatusCode, "Dapr's HTTP pub/sub contract requires 200 regardless of outcome -- SUCCESS/RETRY/DROP is conveyed in the body, not the status")

	var got map[string]string
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&got))
	return got
}

func cdcEnvelope(after map[string]any) []byte {
	envelope := map[string]any{
		"data": map[string]any{
			"payload": map[string]any{
				"after": after,
			},
		},
	}
	body, err := json.Marshal(envelope)
	if err != nil {
		panic(err)
	}
	return body
}

// routedEnvelope is the shape kaiten's Debezium publishes once its Outbox
// EventRouter is configured: the row itself, its data column under "payload".
// cdcEnvelope is the raw change event it published before; Handle must read
// both while a deployment moves from one to the other.
func routedEnvelope(row map[string]any) []byte {
	payload := map[string]any{}
	for key, value := range row {
		if key == "data" {
			key = "payload"
		}
		payload[key] = value
	}
	body, err := json.Marshal(map[string]any{
		"traceparent": "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01",
		"data":        map[string]any{"payload": payload},
	})
	if err != nil {
		panic(err)
	}
	return body
}

func TestHandle_RoutedEventIsDelivered(t *testing.T) {
	svixAPI := givenSvixAnswering(t, http.StatusAccepted, acceptedBody)
	inboxStore := &fakeInbox{}

	got := postEvent(t, newTestApp(NewHandler(svixAPI.client, inboxStore, allowing())), routedEnvelope(map[string]any{
		"id":              "evt-1",
		"organization_id": "org-1",
		"event_name":      "customer.created",
		"event_type":      "com.kaiten.customer.v1.created",
		"data":            `{"id":"cust-1"}`,
	}))

	assert.Equal(t, "SUCCESS", got["status"])
	assert.Equal(t, 1, inboxStore.marked)
	assert.Equal(t, []string{"evt-1"}, svixAPI.eventIDs, "the row's id, not the envelope's, is the Svix EventId")
}

func TestHandle_UnparsableCloudEventsEnvelopeIsDropped(t *testing.T) {
	h := NewHandler(nil, nil, nil)
	app := newTestApp(h)

	got := postEvent(t, app, []byte("not json at all"))

	assert.Equal(t, "DROP", got["status"])
}

func TestHandle_DebeziumHeartbeatIsAcknowledged(t *testing.T) {
	// No Svix client, no inbox, no quota: a heartbeat must touch none of them.
	h := NewHandler(nil, nil, nil)
	app := newTestApp(h)

	body, err := json.Marshal(map[string]any{
		"specversion":     "1.0",
		"type":            debezium.HeartbeatType,
		"source":          "/debezium/heartbeat",
		"id":              "heartbeat",
		"datacontenttype": "application/json",
		"data":            map[string]any{},
	})
	require.NoError(t, err)

	got := postEvent(t, app, body)

	assert.Equal(t, "SUCCESS", got["status"], "a DROP makes Dapr log a warning for every heartbeat")
}

func TestHandle_EmptyEventIDIsDroppedSilently(t *testing.T) {
	// Debezium sends an empty "after" envelope on table CREATE events --
	// handler.go's own comment says this must be dropped silently, not
	// treated as a parse failure.
	h := NewHandler(nil, nil, nil)
	app := newTestApp(h)

	body := cdcEnvelope(map[string]any{
		"id":              "",
		"organization_id": "org-1",
		"event_name":      "customer.created",
		"event_type":      "com.kaiten.customer.v1.created",
		"data":            `{}`,
	})

	got := postEvent(t, app, body)

	assert.Equal(t, "DROP", got["status"])
}

func TestHandle_TransientSvixFailureLeavesEventUnprocessed(t *testing.T) {
	// The point of the whole ordering: a 5xx must leave the inbox empty, or
	// the RETRY below comes back, reads a "processed" row, and skips the
	// delivery for good -- the customer never gets the webhook and nothing
	// anywhere reports an error.
	svixAPI := givenSvixAnswering(t, http.StatusInternalServerError, `{"code":"server_error"}`)
	inboxStore := &fakeInbox{}

	got := postEvent(t, newTestApp(NewHandler(svixAPI.client, inboxStore, allowing())), customerCreatedEnvelope())

	assert.Equal(t, "RETRY", got["status"])
	assert.Equal(t, 1, svixAPI.calls)
	assert.Zero(t, inboxStore.marked, "a transient Svix failure must not record the event as processed")
}

func TestHandle_TransportFailureLeavesEventUnprocessed(t *testing.T) {
	// A connection failure carries no HTTP status at all; it is transient by
	// definition and must be treated like a 5xx.
	serverURL, err := url.Parse("http://127.0.0.1:1")
	require.NoError(t, err)
	client, err := svix.New("testsk", &svix.SvixOptions{
		ServerUrl:     serverURL,
		RetrySchedule: &[]time.Duration{},
	})
	require.NoError(t, err)

	inboxStore := &fakeInbox{}

	got := postEvent(t, newTestApp(NewHandler(client, inboxStore, allowing())), customerCreatedEnvelope())

	assert.Equal(t, "RETRY", got["status"])
	assert.Zero(t, inboxStore.marked, "an unreachable Svix must not record the event as processed")
}

func TestHandle_SuccessfulDeliveryMarksEventProcessed(t *testing.T) {
	svixAPI := givenSvixAnswering(t, http.StatusAccepted, acceptedBody)
	inboxStore := &fakeInbox{}

	got := postEvent(t, newTestApp(NewHandler(svixAPI.client, inboxStore, allowing())), customerCreatedEnvelope())

	assert.Equal(t, "SUCCESS", got["status"])
	assert.Equal(t, 1, inboxStore.marked, "a delivered event must be recorded as processed")
	assert.Equal(t, []string{"evt-1"}, svixAPI.eventIDs, "the CDC event id is sent as Svix's EventId -- that is what makes a redelivery harmless")
}

func TestHandle_PermanentSvixRejectionIsRecordedAndDropped(t *testing.T) {
	// A 422 will fail identically forever. Retrying it is a poison loop, so
	// the event is recorded and dropped rather than sent back to Dapr.
	svixAPI := givenSvixAnswering(t, http.StatusUnprocessableEntity, `{"code":"validation_error"}`)
	inboxStore := &fakeInbox{}

	got := postEvent(t, newTestApp(NewHandler(svixAPI.client, inboxStore, allowing())), customerCreatedEnvelope())

	assert.Equal(t, "DROP", got["status"])
	assert.Equal(t, 1, svixAPI.calls)
	assert.Equal(t, 1, inboxStore.marked)
}

func TestDispatcherDeliveryUsesOriginalEventAndInbox(t *testing.T) {
	event, err := debezium.Parse(customerCreatedEnvelope())
	require.NoError(t, err)

	t.Run("redelivery across cutover skips the external effect", func(t *testing.T) {
		svixAPI := givenSvixAnswering(t, http.StatusAccepted, acceptedBody)
		h := NewHandler(svixAPI.client, &fakeInbox{alreadyProcessed: true}, allowing())
		require.NoError(t, h.Consume(t.Context(), event))
		require.Zero(t, svixAPI.calls)
	})
	t.Run("a provider failure is retried by the dispatcher", func(t *testing.T) {
		svixAPI := givenSvixAnswering(t, http.StatusServiceUnavailable, `{}`)
		store := &fakeInbox{}
		h := NewHandler(svixAPI.client, store, allowing())
		require.Error(t, h.Consume(t.Context(), event))
		require.Zero(t, store.marked)
		require.Equal(t, []string{event.ID}, svixAPI.eventIDs)
	})
}

func TestDispatcherDeliveryRequiresSaaSInboxReceipt(t *testing.T) {
	event, err := debezium.Parse(customerCreatedEnvelope())
	require.NoError(t, err)

	svixAPI := givenSvixAnswering(t, http.StatusAccepted, acceptedBody)
	store := &fakeInbox{markErr: errors.New("SaaS database unavailable after send")}
	h := NewHandler(svixAPI.client, store, allowing())
	require.Error(t, h.Consume(t.Context(), event))
	require.Equal(t, []string{event.ID}, svixAPI.eventIDs)
	require.Zero(t, store.marked)
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestDispatcherDeliveryCanAttemptRefundAfterSendCancellation(t *testing.T) {
	event, err := debezium.Parse(customerCreatedEnvelope())
	require.NoError(t, err)
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()

	// No network or provider credentials. Lose the response after quota has
	// been debited, and make the request context unusable for compensation.
	transport := roundTripFunc(func(req *http.Request) (*http.Response, error) {
		cancel()
		return nil, req.Context().Err()
	})
	client, err := svix.New("testsk", &svix.SvixOptions{
		HTTPClient:    &http.Client{Transport: transport},
		RetrySchedule: &[]time.Duration{},
	})
	require.NoError(t, err)
	quota := allowing()
	store := &fakeInbox{}
	require.Error(t, NewHandler(client, store, quota).Consume(ctx, event))
	require.Equal(t, []float64{1, -1}, quota.deltas)
	require.Zero(t, store.marked)
}

func TestHandle_DuplicateEventSkipsSvixEntirely(t *testing.T) {
	svixAPI := givenSvixAnswering(t, http.StatusAccepted, `{}`)
	inboxStore := &fakeInbox{alreadyProcessed: true}

	got := postEvent(t, newTestApp(NewHandler(svixAPI.client, inboxStore, allowing())), customerCreatedEnvelope())

	assert.Equal(t, "SUCCESS", got["status"])
	assert.Zero(t, svixAPI.calls, "an event already recorded as processed must not be sent to Svix again")
	assert.Zero(t, inboxStore.marked)
}

func TestHandle_UnreadableInboxRetriesWithoutCallingSvix(t *testing.T) {
	svixAPI := givenSvixAnswering(t, http.StatusAccepted, `{}`)
	inboxStore := &fakeInbox{readErr: errors.New("database unavailable")}

	got := postEvent(t, newTestApp(NewHandler(svixAPI.client, inboxStore, allowing())), customerCreatedEnvelope())

	assert.Equal(t, "RETRY", got["status"])
	assert.Zero(t, svixAPI.calls)
}

func TestHandle_UnrecordableDeliveryStillSucceeds(t *testing.T) {
	// The message is at Svix, which dedups the redelivery on its EventId, so
	// a lost inbox row costs an extra API call -- not a lost webhook.
	svixAPI := givenSvixAnswering(t, http.StatusAccepted, acceptedBody)
	inboxStore := &fakeInbox{markErr: errors.New("database unavailable")}

	got := postEvent(t, newTestApp(NewHandler(svixAPI.client, inboxStore, allowing())), customerCreatedEnvelope())

	assert.Equal(t, "SUCCESS", got["status"])
	assert.Equal(t, 1, svixAPI.calls)
}

func TestHandle_UnparsableEventDataIsDropped(t *testing.T) {
	h := NewHandler(nil, nil, nil)
	app := newTestApp(h)

	body := cdcEnvelope(map[string]any{
		"id":              "evt-1",
		"organization_id": "org-1",
		"event_name":      "customer.created",
		"event_type":      "com.kaiten.customer.v1.created",
		// Debezium JSONB columns arrive double-encoded (a JSON string whose
		// value is itself JSON) -- this is neither, so ParseData must fail.
		"data": "not valid json",
	})

	got := postEvent(t, app, body)

	assert.Equal(t, "DROP", got["status"])
}

func TestHandle_EachDeliveredEventIsCountedOnce(t *testing.T) {
	svixAPI := givenSvixAnswering(t, http.StatusAccepted, acceptedBody)
	quota := allowing()

	got := postEvent(t, newTestApp(NewHandler(svixAPI.client, &fakeInbox{}, quota)), customerCreatedEnvelope())

	assert.Equal(t, "SUCCESS", got["status"])
	assert.Equal(t, []float64{1}, quota.deltas)
	assert.Equal(t, []string{"org-1/" + EntitlementSlug}, quota.orgs, "counted on the event's organization, under the webhooks entitlement")
}

// Overuse is recorded, never enforced: an organization past its month's allowance
// still gets its webhook, and Core keeps the refused count in its audit trail.
func TestHandle_EventOverTheAllowanceIsStillSent(t *testing.T) {
	svixAPI := givenSvixAnswering(t, http.StatusAccepted, acceptedBody)
	inboxStore := &fakeInbox{}

	got := postEvent(t, newTestApp(NewHandler(svixAPI.client, inboxStore, overAllowance())), customerCreatedEnvelope())

	assert.Equal(t, "SUCCESS", got["status"])
	assert.Equal(t, 1, svixAPI.calls, "an event over the allowance must still reach Svix")
	assert.Equal(t, 1, inboxStore.marked)
}

// An event over the allowance was never counted, so a failed send has nothing to
// give back: a -1 would take an event off the month that was never on it.
func TestHandle_FailedSendOverTheAllowanceGivesNothingBack(t *testing.T) {
	svixAPI := givenSvixAnswering(t, http.StatusInternalServerError, `{"code":"x"}`)
	quota := overAllowance()

	got := postEvent(t, newTestApp(NewHandler(svixAPI.client, &fakeInbox{}, quota)), customerCreatedEnvelope())

	assert.Equal(t, "RETRY", got["status"])
	assert.Empty(t, quota.deltas)
}

// A licence that grants no webhook events at all is the one "no" that stops an event:
// recorded and dropped, because every redelivery would be refused the same way.
func TestHandle_EventTheLicenceGrantsNoneOfIsDroppedWithoutReachingSvix(t *testing.T) {
	for name, quota := range map[string]*fakeQuota{
		// Every event is over a 0 limit, so the 409 is followed by a read.
		"a grant of 0":             {consumeErr: fmt.Errorf("report: %w", sdk.ErrThresholdExceeded), granted: false},
		"no grant, or no instance": {consumeErr: fmt.Errorf("report: %w", entitlementcheck.ErrNotLicensed)},
	} {
		t.Run(name, func(t *testing.T) {
			svixAPI := givenSvixAnswering(t, http.StatusAccepted, acceptedBody)
			inboxStore := &fakeInbox{}

			got := postEvent(t, newTestApp(NewHandler(svixAPI.client, inboxStore, quota)), customerCreatedEnvelope())

			assert.Equal(t, "DROP", got["status"])
			assert.Zero(t, svixAPI.calls, "an event the licence grants none of must never reach Svix")
			assert.Equal(t, 1, inboxStore.marked)
		})
	}
}

// Over the limit with a grant that cannot be read could be either: neither sent nor
// dropped, but retried.
func TestHandle_OverTheLimitWithAnUnreadableGrantRetries(t *testing.T) {
	svixAPI := givenSvixAnswering(t, http.StatusAccepted, acceptedBody)
	inboxStore := &fakeInbox{}
	quota := &fakeQuota{consumeErr: fmt.Errorf("report: %w", sdk.ErrThresholdExceeded), grantErr: errors.New("kbk unavailable")}

	got := postEvent(t, newTestApp(NewHandler(svixAPI.client, inboxStore, quota)), customerCreatedEnvelope())

	assert.Equal(t, "RETRY", got["status"])
	assert.Zero(t, svixAPI.calls)
	assert.Zero(t, inboxStore.marked)
}

// The KbK not answering is not the licence saying no: nothing is sent, and the event
// comes back rather than being lost.
func TestHandle_UnverifiableAllowanceRetriesWithoutReachingSvix(t *testing.T) {
	svixAPI := givenSvixAnswering(t, http.StatusAccepted, acceptedBody)
	inboxStore := &fakeInbox{}

	got := postEvent(t, newTestApp(NewHandler(svixAPI.client, inboxStore, &fakeQuota{consumeErr: errors.New("kbk unavailable")})), customerCreatedEnvelope())

	assert.Equal(t, "RETRY", got["status"])
	assert.Zero(t, svixAPI.calls)
	assert.Zero(t, inboxStore.marked)
}

// Not sent, so not spent: a retried send consumes again, and must not be counted
// twice for one event.
func TestHandle_FailedSendGivesTheEventBack(t *testing.T) {
	for name, status := range map[string]int{"transient": http.StatusInternalServerError, "permanent": http.StatusUnprocessableEntity} {
		t.Run(name, func(t *testing.T) {
			svixAPI := givenSvixAnswering(t, status, `{"code":"x"}`)
			quota := allowing()

			postEvent(t, newTestApp(NewHandler(svixAPI.client, &fakeInbox{}, quota)), customerCreatedEnvelope())

			assert.Equal(t, []float64{1, -1}, quota.deltas)
		})
	}
}

func TestHandle_DuplicateEventIsNotCounted(t *testing.T) {
	svixAPI := givenSvixAnswering(t, http.StatusAccepted, acceptedBody)
	quota := allowing()

	postEvent(t, newTestApp(NewHandler(svixAPI.client, &fakeInbox{alreadyProcessed: true}, quota)), customerCreatedEnvelope())

	assert.Empty(t, quota.deltas, "an event already delivered must not be counted again")
}

// entitlementEventEnvelope is an event Core emits about an entitlement's usage, with
// the slug under key -- Core spells it two ways, see countsItself.
func entitlementEventEnvelope(eventType, key, slug string) []byte {
	data, err := json.Marshal(map[string]any{key: slug})
	if err != nil {
		panic(err)
	}
	return cdcEnvelope(map[string]any{
		"id":              "evt-2",
		"organization_id": "org-1",
		"event_name":      "ENTITLEMENT_USAGE_REPORT_ACCEPTED",
		"event_type":      eventType,
		"data":            string(data),
	})
}

// Counting an event reports webhooks usage, and Core answers the report with an
// event about webhooks usage. Counted in turn, that event reported again, and the
// meter fed itself without end -- the loop that saturated the KbK on 2026-10-15.
// The meter's own events are sent and never counted.
func TestHandle_TheMetersOwnEventsAreSentButNotCounted(t *testing.T) {
	for name, envelope := range map[string][]byte{
		"usage report accepted": entitlementEventEnvelope("com.kaiten.instance.entitlement.v1.usage_report_accepted", "entitlement_slug", EntitlementSlug),
		"usage report rejected": entitlementEventEnvelope("com.kaiten.instance.entitlement.v1.usage_report_rejected", "entitlement_slug", EntitlementSlug),
		"value read":            entitlementEventEnvelope("com.kaiten.instance.entitlement.v1.value_get", "entitlement_slug", EntitlementSlug),
		"cap exceeded":          entitlementEventEnvelope("com.kaiten.instance.entitlement.v1.cap_exceeded", "entitlement_slug", EntitlementSlug),
		"usage reached":         entitlementEventEnvelope("com.kaiten.instance.entitlement.v1.usage_reached", "entitlementSlug", EntitlementSlug),
	} {
		t.Run(name, func(t *testing.T) {
			svixAPI := givenSvixAnswering(t, http.StatusAccepted, acceptedBody)
			inboxStore := &fakeInbox{}
			quota := allowing()

			got := postEvent(t, newTestApp(NewHandler(svixAPI.client, inboxStore, quota)), envelope)

			assert.Equal(t, "SUCCESS", got["status"])
			assert.Equal(t, 1, svixAPI.calls, "the organization still gets its own usage events")
			assert.Equal(t, 1, inboxStore.marked)
			assert.Empty(t, quota.orgs, "the meter's own event must not be reported back to the meter")
		})
	}
}

// Not counted, so a failed send has nothing to give back.
func TestHandle_FailedSendOfTheMetersOwnEventGivesNothingBack(t *testing.T) {
	svixAPI := givenSvixAnswering(t, http.StatusInternalServerError, `{"code":"x"}`)
	quota := allowing()

	envelope := entitlementEventEnvelope("com.kaiten.instance.entitlement.v1.usage_report_accepted", "entitlement_slug", EntitlementSlug)
	got := postEvent(t, newTestApp(NewHandler(svixAPI.client, &fakeInbox{}, quota)), envelope)

	assert.Equal(t, "RETRY", got["status"])
	assert.Empty(t, quota.deltas)
}

// Only the webhooks entitlement's events are the meter's own. A customer's report
// of any other entitlement -- seats, API calls -- is an event like any other, and
// counted.
func TestHandle_OtherEntitlementsEventsAreCounted(t *testing.T) {
	svixAPI := givenSvixAnswering(t, http.StatusAccepted, acceptedBody)
	quota := allowing()

	envelope := entitlementEventEnvelope("com.kaiten.instance.entitlement.v1.usage_report_accepted", "entitlement_slug", "seats")
	got := postEvent(t, newTestApp(NewHandler(svixAPI.client, &fakeInbox{}, quota)), envelope)

	assert.Equal(t, "SUCCESS", got["status"])
	assert.Equal(t, []float64{1}, quota.deltas)
}

func TestCountsItself(t *testing.T) {
	tests := []struct {
		name      string
		eventType string
		data      map[string]any
		want      bool
	}{
		{"report about webhooks", "com.kaiten.instance.entitlement.v1.usage_report_accepted", map[string]any{"entitlement_slug": EntitlementSlug}, true},
		{"usage resource about webhooks", "com.kaiten.instance.entitlement.v1.usage_reached", map[string]any{"entitlementSlug": EntitlementSlug}, true},
		{"report about another entitlement", "com.kaiten.instance.entitlement.v1.usage_report_accepted", map[string]any{"entitlement_slug": "seats"}, false},
		{"another event naming webhooks", "com.kaiten.license.v1.updated", map[string]any{"entitlement_slug": EntitlementSlug}, false},
		{"entitlement event without a slug", "com.kaiten.instance.entitlement.v1.usage_report_accepted", map[string]any{}, false},
		{"slug that is not a string", "com.kaiten.instance.entitlement.v1.usage_report_accepted", map[string]any{"entitlement_slug": 42}, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.want, countsItself(tt.eventType, tt.data))
		})
	}
}

// TestHandle_LinksTheBrokerPublish holds the request span to what Handle adds:
// the messaging attributes of the broker hop, and a link to the span that
// published to RabbitMQ, read from the AMQP traceparent the sidecar forwards
// as metadata.traceparent.
func TestHandle_LinksTheBrokerPublish(t *testing.T) {
	spans := tracetest.NewSpanRecorder()
	provider := sdktrace.NewTracerProvider(sdktrace.WithSpanProcessor(spans))
	t.Cleanup(func() { _ = provider.Shutdown(context.Background()) })

	svixAPI := givenSvixAnswering(t, http.StatusAccepted, acceptedBody)
	app := fiber.New()
	app.Use(otelfiber.Middleware(otelfiber.WithTracerProvider(provider)))
	app.Post("/dapr"+Route, NewHandler(svixAPI.client, &fakeInbox{}, allowing()).Handle)

	req := httptest.NewRequest(http.MethodPost, "/dapr"+Route, bytes.NewReader(customerCreatedEnvelope()))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("metadata.traceparent", "00-fb272e8a50f21fb0933833c0a8369841-4e9fb7b3c86c5724-03")
	resp, err := app.Test(req)
	require.NoError(t, err)
	require.Equal(t, http.StatusOK, resp.StatusCode)

	ended := spans.Ended()
	require.Len(t, ended, 1)
	span := ended[0]

	attributes := map[attribute.Key]string{}
	for _, kv := range span.Attributes() {
		attributes[kv.Key] = kv.Value.String()
	}
	assert.Equal(t, "rabbitmq", attributes["messaging.system"])
	assert.Equal(t, Topic, attributes["messaging.destination.name"])
	assert.Equal(t, "evt-1", attributes["messaging.message.id"])

	require.Len(t, span.Links(), 1, "the request span must link the broker publish")
	assert.Equal(t, "fb272e8a50f21fb0933833c0a8369841", span.Links()[0].SpanContext.TraceID().String())
	assert.Equal(t, "4e9fb7b3c86c5724", span.Links()[0].SpanContext.SpanID().String())
}
