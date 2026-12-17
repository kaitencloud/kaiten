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
