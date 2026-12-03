package kbkbootstrap

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// contractServer serves an OpenAPI document whose DELETE /entitlements/{slug}
// declares responses, under /api/openapi.json as the gateway does.
func contractServer(t *testing.T, status int, document string) string {
	t.Helper()

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, "/api/openapi.json", r.URL.Path)
		assert.Empty(t, r.Header.Get("Authorization"), "the contract is public and is read without a credential")
		w.WriteHeader(status)
		_, _ = w.Write([]byte(document))
	}))
	t.Cleanup(server.Close)

	return server.URL + "/api"
}

func deleteDeclaring(statuses string) string {
	return `{"paths":{"/entitlements/{entitlementSlug}":{"delete":{"responses":{` + statuses + `}}}}}`
}

func TestPreflightAcceptsACoreThatRetiresEntitlements(t *testing.T) {
	t.Parallel()

	url := contractServer(t, http.StatusOK, deleteDeclaring(`"204":{},"404":{},"409":{}`))

	require.NoError(t, RequireConvergenceSupport(t.Context(), http.DefaultClient, url))
}

// The Core before the change declared no 409, and the convergence would fail against
// it halfway: that is the case this guard exists for, so it is named, not generic.
func TestPreflightRefusesACoreThatCannotRetireEntitlements(t *testing.T) {
	t.Parallel()

	url := contractServer(t, http.StatusOK, deleteDeclaring(`"204":{},"404":{},"500":{}`))

	require.ErrorIs(t, RequireConvergenceSupport(t.Context(), http.DefaultClient, url), ErrCoreTooOld)
}

// Not being able to read the contract is not permission to go ahead.
func TestPreflightRefusesWhatItCannotRead(t *testing.T) {
	t.Parallel()

	for name, answer := range map[string]struct {
		status   int
		document string
	}{
		"the contract is unavailable": {http.StatusServiceUnavailable, `{}`},
		"the contract is not JSON":    {http.StatusOK, `<html>`},
		"the operation is missing":    {http.StatusOK, `{"paths":{}}`},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()

			url := contractServer(t, answer.status, answer.document)

			err := RequireConvergenceSupport(t.Context(), http.DefaultClient, url)
			require.Error(t, err)
			assert.NotErrorIs(t, err, ErrCoreTooOld)
		})
	}
}
