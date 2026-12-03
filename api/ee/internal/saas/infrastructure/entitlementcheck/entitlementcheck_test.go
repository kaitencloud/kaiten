package entitlementcheck

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	organization = "0b0e3f8a-6d1c-4c52-9a4e-2f1d7c9b5e10"
	slug         = "webhooks"
)

// kbk answers the one report the checker makes, for organization's instance, with
// status and body, and records the delta of every report it served.
func kbk(t *testing.T, status int, body string) (url string, deltas *[]float64) {
	t.Helper()

	deltas = &[]float64{}
	wantPath := "/instances/" + organization + "/entitlements/" + slug + "/usage"

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, http.MethodPost, r.Method)
		assert.Equal(t, wantPath, r.URL.Path)
		assert.Equal(t, "Bearer kbk-credential", r.Header.Get("Authorization"))

		var report struct {
			Value struct {
				Value float64 `json:"value"`
			} `json:"value"`
			Behavior string `json:"behavior"`
		}
		assert.NoError(t, json.NewDecoder(r.Body).Decode(&report))
		assert.Equal(t, "append", report.Behavior, "a quota is spent one unit at a time, never set")
		*deltas = append(*deltas, report.Value.Value)

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(server.Close)

	return server.URL, deltas
}

func credential(t *testing.T) string {
	t.Helper()

	path := filepath.Join(t.TempDir(), "dogfooding-token")
	require.NoError(t, os.WriteFile(path, []byte("kbk-credential\n"), 0o600))

	return path
}

const usage = `{"entitlementId":"e1","entitlementSlug":"webhooks","licenseId":"l1","licenseSlug":"beta-tester","value":{"type":"number","value":1}}`

func TestConsumeAndReleaseReportOneUnitEachWay(t *testing.T) {
	t.Parallel()

	url, deltas := kbk(t, http.StatusOK, usage)
	checker, err := New(url, credential(t))
	require.NoError(t, err)

	require.NoError(t, checker.Consume(context.Background(), organization, slug))
	require.NoError(t, checker.Release(context.Background(), organization, slug))

	assert.Equal(t, []float64{1, -1}, *deltas)
}

func TestVerifiedWebhookRefundIsIdempotentAfterLostReply(t *testing.T) {
	var mu sync.Mutex
	ledger := map[string]float64{}
	refundLost := false
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		assert.Equal(t, "/instances/"+organization+"/entitlements/"+slug+"/usage", r.URL.Path)
		var report struct {
			Value struct{ Value float64 } `json:"value"`
		}
		assert.NoError(t, json.NewDecoder(r.Body).Decode(&report))
		key := r.Header.Get("Idempotency-Key")
		if old, found := ledger[key]; found {
			assert.Equal(t, old, report.Value.Value)
		} else {
			ledger[key] = report.Value.Value
			if report.Value.Value < 0 {
				refundLost = true
				// Commit the credit but lose the answer. A fresh checker
				// must retry the SAME negative report, not invent a key.
				http.Error(w, "lost refund reply", http.StatusGatewayTimeout)
				return
			}
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"transactionId": key})
	}))
	t.Cleanup(server.Close)
	file := credential(t)
	checker, err := New(server.URL, file)
	require.NoError(t, err)
	const eventID = "evt-1"
	require.NoError(t, checker.ConsumeWebhookEvent(t.Context(), organization, eventID))
	require.Error(t, checker.RefundWebhookEvent(t.Context(), organization, eventID))
	checker, err = New(server.URL, file)
	require.NoError(t, err)
	require.NoError(t, checker.RefundWebhookEvent(t.Context(), organization, eventID))
	mu.Lock()
	defer mu.Unlock()
	require.True(t, refundLost)
	require.Equal(t, map[string]float64{
		WebhookEventKey("debit", organization, eventID):  1,
		WebhookEventKey("refund", organization, eventID): -1,
	}, ledger)
}

func TestWebhookUsageAndGrantDoNotTreatARouteMissAsNoLicence(t *testing.T) {
	for _, tc := range []struct {
		name, reportCode, grantCode string
		missing                     bool
	}{
		{name: "gateway route missing"},
		{name: "wrong grant endpoint", reportCode: "Other.NotFound", grantCode: "GetEntitlementUsageMetrics.EntitlementNotFound"},
		{name: "instance has no grant", reportCode: "ReportEntitlementUsageMetric.ContextNotFound", grantCode: "GetEntitlementUsageMetrics.EntitlementNotAssigned", missing: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				code := tc.grantCode
				if r.Method == http.MethodPost {
					code = tc.reportCode
				}
				w.Header().Set("Content-Type", "application/problem+json")
				w.WriteHeader(http.StatusNotFound)
				_ = json.NewEncoder(w).Encode(map[string]any{"status": http.StatusNotFound, "code": code})
			}))
			t.Cleanup(server.Close)
			checker, err := New(server.URL, credential(t))
			require.NoError(t, err)
			err = checker.ConsumeWebhookEvent(t.Context(), organization, "evt-1")
			require.Error(t, err)
			require.Equal(t, tc.missing, errors.Is(err, ErrNotLicensed))
			granted, err := checker.GrantedForReplay(t.Context(), organization, slug)
			require.False(t, granted)
			if tc.missing {
				require.NoError(t, err)
			} else {
				require.Error(t, err)
			}
		})
	}
}

func TestWebhookDebitRequiresAnEchoedTransactionID(t *testing.T) {
	url, deltas := kbk(t, http.StatusOK, usage)
	checker, err := New(url, credential(t))
	require.NoError(t, err)
	require.ErrorContains(t, checker.ConsumeWebhookEvent(t.Context(), organization, "evt-1"), "did not confirm the webhook idempotency key")
	require.Equal(t, []float64{1}, *deltas, "an incompatible authority may already have counted this report; gate enabling on verified compatibility")
}

// The licence's limit is reached: the one refusal a caller may present as "your plan
// does not allow this", so it has to be told apart from every other failure.
func TestConsumeRefusedByTheLicenceIsAThresholdExceeded(t *testing.T) {
	t.Parallel()

	url, _ := kbk(t, http.StatusConflict, `{"status":409,"title":"Conflict","code":"ReportEntitlementUsage.ThresholdExceeded"}`)
	checker, err := New(url, credential(t))
	require.NoError(t, err)

	err = checker.Consume(context.Background(), organization, slug)

	require.ErrorIs(t, err, sdk.ErrThresholdExceeded)
}

// No allowance at all is the licence's answer too, and told apart from the allowance
// being used up: Core answers 404 for an organization it has no instance for and for
// a licence that does not grant the slug alike.
func TestConsumeOnAnOrganizationWithNoAllowanceIsNotLicensed(t *testing.T) {
	t.Parallel()

	url, _ := kbk(t, http.StatusNotFound, `{"status":404,"title":"Not Found","code":"ReportEntitlementUsageMetric.ContextNotFound"}`)
	checker, err := New(url, credential(t))
	require.NoError(t, err)

	err = checker.Consume(context.Background(), organization, slug)

	require.ErrorIs(t, err, ErrNotLicensed)
	assert.NotErrorIs(t, err, sdk.ErrThresholdExceeded)
}

// Everything else that keeps the KbK from counting is an error, never a refusal: a
// refusal is a claim about the licence, and the KbK made none.
func TestConsumeReportsWhatItCouldNotCount(t *testing.T) {
	t.Parallel()

	for name, answer := range map[string]struct {
		status int
		body   string
	}{
		"the KbK fails":             {http.StatusInternalServerError, `{"status":500,"title":"Internal Server Error"}`},
		"the credential is refused": {http.StatusForbidden, `{"status":403,"title":"Forbidden","code":"Auth.MissingScope"}`},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()

			url, _ := kbk(t, answer.status, answer.body)
			checker, err := New(url, credential(t))
			require.NoError(t, err)

			err = checker.Consume(context.Background(), organization, slug)

			require.Error(t, err)
			assert.False(t, errors.Is(err, sdk.ErrThresholdExceeded), "a failure to count must not read as the limit")
			assert.False(t, errors.Is(err, ErrNotLicensed), "a failure to count must not read as no allowance")
		})
	}

	t.Run("the credential is not on disk yet", func(t *testing.T) {
		t.Parallel()

		url, deltas := kbk(t, http.StatusOK, usage)
		checker, err := New(url, filepath.Join(t.TempDir(), "absent"))
		require.NoError(t, err)

		require.Error(t, checker.Consume(context.Background(), organization, slug))
		assert.Empty(t, *deltas, "a report went out with no credential")
	})
}

// The credential is read per report, so a rotation is picked up without a restart.
func TestConsumePresentsTheCredentialOnDiskNow(t *testing.T) {
	t.Parallel()

	var presented atomic.Value
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		presented.Store(r.Header.Get("Authorization"))
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(usage))
	}))
	t.Cleanup(server.Close)

	path := credential(t)
	checker, err := New(server.URL, path)
	require.NoError(t, err)

	require.NoError(t, checker.Consume(context.Background(), organization, slug))
	assert.Equal(t, "Bearer kbk-credential", presented.Load())

	require.NoError(t, os.WriteFile(path, []byte("rotated-credential"), 0o600))

	require.NoError(t, checker.Consume(context.Background(), organization, slug))
	assert.Equal(t, "Bearer rotated-credential", presented.Load())
}

// A caller acting for no organization has no licence to count against, and nothing
// is reported for it.
func TestACallerWithNoOrganizationIsNotCounted(t *testing.T) {
	t.Parallel()

	url, deltas := kbk(t, http.StatusOK, usage)
	checker, err := New(url, credential(t))
	require.NoError(t, err)

	require.Error(t, checker.Consume(context.Background(), "", slug))
	assert.Empty(t, *deltas)
}

func TestNewRequiresWhereToReportAndWithWhat(t *testing.T) {
	t.Parallel()

	_, err := New("", "/token")
	require.Error(t, err)

	_, err = New("https://kbk.example/api", " ")
	require.Error(t, err)
}

// grant answers the one read Entitled makes, for org_acme's instance, with status
// and body.
func grant(t *testing.T, status int, body string) string {
	t.Helper()

	wantPath := "/instances/" + externalid.DeriveOrganizationID("org_acme").String() + "/entitlements/" + slug + "/usage"

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, http.MethodGet, r.Method, "reading a grant spends nothing")
		assert.Equal(t, wantPath, r.URL.Path)
		assert.Equal(t, "Bearer kbk-credential", r.Header.Get("Authorization"))

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(server.Close)

	return server.URL
}

func usageLimitedTo(limit string) string {
	return `{"entitlementId":"e1","entitlementSlug":"webhooks","licenseId":"l1","licenseSlug":"beta-tester","value":{"type":"number","value":0}` +
		limit + `}`
}

// Any grant but 0 serves webhooks: how many events are then sent is delivery's count.
func TestEntitledIsAnyGrantButZero(t *testing.T) {
	t.Parallel()

	for name, answer := range map[string]struct {
		status int
		body   string
		want   bool
	}{
		"unlimited":                        {http.StatusOK, usageLimitedTo(`,"limit":{"type":"number","value":-1}`), true},
		"a monthly allowance":              {http.StatusOK, usageLimitedTo(`,"limit":{"type":"number","value":1000}`), true},
		"no events at all":                 {http.StatusOK, usageLimitedTo(`,"limit":{"type":"number","value":0}`), false},
		"a grant with no value":            {http.StatusOK, usageLimitedTo(``), false},
		"no instance, or no grant, for it": {http.StatusNotFound, `{"status":404,"title":"Not Found"}`, false},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()

			checker, err := New(grant(t, answer.status, answer.body), credential(t))
			require.NoError(t, err)

			entitled, err := checker.Entitled(context.Background(), "org_acme", slug)
			require.NoError(t, err)
			assert.Equal(t, answer.want, entitled)
		})
	}
}

// The KbK not answering is never a no, and neither is a grant of the wrong shape.
func TestEntitledReportsWhatItCouldNotRead(t *testing.T) {
	t.Parallel()

	for name, answer := range map[string]struct {
		status int
		body   string
	}{
		"the KbK fails":             {http.StatusInternalServerError, `{"status":500,"title":"Internal Server Error"}`},
		"the credential is refused": {http.StatusForbidden, `{"status":403,"title":"Forbidden"}`},
		"a BOOLEAN under the slug":  {http.StatusOK, usageLimitedTo(`,"limit":{"type":"boolean","value":true}`)},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()

			checker, err := New(grant(t, answer.status, answer.body), credential(t))
			require.NoError(t, err)

			_, err = checker.Entitled(context.Background(), "org_acme", slug)
			require.Error(t, err)
		})
	}
}
