package stripe

import (
	"bytes"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/stretchr/testify/require"
)

// A POST answered 401 is sent again whole: the renewed bearer, the same
// body, the same idempotency key.
func TestRenewingReplaysAPostWhole(t *testing.T) {
	type seen struct{ auth, key, body string }
	var (
		mu       sync.Mutex
		requests []seen
	)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		mu.Lock()
		requests = append(requests, seen{r.Header.Get("Authorization"), r.Header.Get("Idempotency-Key"), string(body)})
		mu.Unlock()
		if r.Header.Get("Authorization") == "Bearer old" {
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = w.Write([]byte(`{"error":{"type":"invalid_request_error"}}`))
			return
		}
		_, _ = w.Write([]byte(`{}`))
	}))
	defer server.Close()

	var rejected []string
	transport := &renewing{base: http.DefaultTransport, renew: func(token string) (string, error) {
		rejected = append(rejected, token)
		return "new", nil
	}}
	request, err := http.NewRequest(http.MethodPost, server.URL+"/v1/customers", bytes.NewBufferString("email=ap%40acme.test"))
	require.NoError(t, err)
	request.Header.Set("Authorization", "Bearer old")
	request.Header.Set("Idempotency-Key", "org:customer:1")

	response, err := transport.RoundTrip(request)

	require.NoError(t, err)
	require.Equal(t, http.StatusOK, response.StatusCode)
	_ = response.Body.Close()
	require.Equal(t, []string{"old"}, rejected)
	require.Equal(t, []seen{
		{"Bearer old", "org:customer:1", "email=ap%40acme.test"},
		{"Bearer new", "org:customer:1", "email=ap%40acme.test"},
	}, requests)
	require.Equal(t, "Bearer old", request.Header.Get("Authorization"), "the caller's request is not modified")
}

// An OAUTH connection's links open its own account, whichever the Dashboard
// login last used: the account's entry, with the object's path as the
// destination. A KEY connection names no account, and links a path.
func TestDashboardURL(t *testing.T) {
	for name, tc := range map[string]struct {
		settings Settings
		want     string
	}{
		"a test key": {
			Settings{Kind: ConnectionKey, SecretKey: "rk_test_A1"},
			"https://dashboard.stripe.com/test/customers/cus_1",
		},
		"a live key": {
			Settings{Kind: ConnectionKey, SecretKey: "rk_live_A1"},
			"https://dashboard.stripe.com/customers/cus_1",
		},
		"an OAuth connection in test mode": {
			Settings{Kind: ConnectionOAuth, AccountID: "acct_1"},
			"https://dashboard.stripe.com/b/acct_1?destination=%2Ftest%2Fcustomers%2Fcus_1",
		},
		"an OAuth connection in live mode": {
			Settings{Kind: ConnectionOAuth, AccountID: "acct_1", Live: true},
			"https://dashboard.stripe.com/b/acct_1?destination=%2Fcustomers%2Fcus_1",
		},
		"an OAuth connection without its account": {
			Settings{Kind: ConnectionOAuth, Live: true},
			"https://dashboard.stripe.com/customers/cus_1",
		},
	} {
		t.Run(name, func(t *testing.T) {
			require.Equal(t, tc.want, dashboardURL(&tc.settings, "customers", "cus_1"))
		})
	}
}
