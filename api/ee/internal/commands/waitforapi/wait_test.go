package waitforapi

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestProbeURLPreservesLegacyConfiguredBaseAndPath(t *testing.T) {
	for _, tc := range []struct{ base, path, want string }{
		{"http://envoy/api/", "/healthz", "http://envoy/api/healthz"},
		{"https://api.example.invalid/api", "/openapi.json", "https://api.example.invalid/api/openapi.json"},
		{"http://envoy/", "readyz", "http://envoy/readyz"},
		{"https://user:synthetic@host.invalid/api", "/healthz", ""},
		{"https://host.invalid/api?synthetic", "/healthz", ""},
		{"https://host.invalid/api?", "/healthz", ""},
		{"ftp://host.invalid", "/healthz", ""},
		{"http://host.invalid/api%2f", "/healthz", ""},
		{"http://host.invalid", "//other.invalid", ""},
		{"http://host.invalid", "/../healthz", ""},
		{"http://host.invalid", "", ""},
	} {
		actual, err := probeURL(tc.base, tc.path)
		require.Equal(t, tc.want, actual)
		if tc.want != "" {
			require.NoError(t, err)
		} else {
			require.Error(t, err)
			require.NotContains(t, err.Error(), "synthetic")
		}
	}
}

type httpFunc func(*http.Request) (*http.Response, error)

func (f httpFunc) RoundTrip(req *http.Request) (*http.Response, error) { return f(req) }

func TestWaitDoesNotFollowRedirectOrAcceptAfterCancellation(t *testing.T) {
	const target = "http://envoy.invalid/api/healthz"
	for _, late := range []bool{false, true} {
		ctx, cancel := context.WithTimeout(t.Context(), time.Second)
		attempts := 0
		fake := httpFunc(func(req *http.Request) (*http.Response, error) {
			attempts++
			require.Equal(t, target, req.URL.String())
			require.Equal(t, http.MethodGet, req.Method)
			require.Empty(t, req.Header.Get("Authorization"))
			res := &http.Response{StatusCode: 204, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(""))}
			if attempts == 1 {
				res.StatusCode = http.StatusFound
				res.Header.Set("Location", "https://other.invalid/")
			} else if late {
				cancel()
			}
			return res, nil
		})
		err := wait(ctx, target, time.Millisecond, fake)
		cancel()
		if late {
			require.ErrorIs(t, err, errWaiting)
		} else {
			require.NoError(t, err)
		}
		require.Equal(t, 2, attempts)
	}
}
