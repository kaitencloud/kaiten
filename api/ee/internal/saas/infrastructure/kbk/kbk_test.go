package kbk

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/require"
)

func TestInstancesUseTheCredentialAsItIsOnDisk(t *testing.T) {
	var got []string
	plane := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got = append(got, r.Method+" "+r.URL.Path+" "+r.Header.Get("Authorization"))
		w.Header().Set("Content-Type", "application/json")
		instance := map[string]any{"slug": "one", "licenseId": "base"}
		switch {
		case r.URL.Path == "/api/instances/gone":
			w.Header().Set("Content-Type", "application/problem+json")
			w.WriteHeader(http.StatusNotFound)
			_ = json.NewEncoder(w).Encode(map[string]any{"status": 404})
		case r.Method == http.MethodPut:
			w.WriteHeader(http.StatusNoContent)
		case r.Method == http.MethodPost:
			w.WriteHeader(http.StatusCreated)
			_ = json.NewEncoder(w).Encode(instance)
		case r.URL.Path == "/api/instances":
			_ = json.NewEncoder(w).Encode(map[string]any{"items": []any{instance}, "hasMore": false})
		default:
			_ = json.NewEncoder(w).Encode(instance)
		}
	}))
	defer plane.Close()
	file := filepath.Join(t.TempDir(), "token")
	instances := New(plane.URL+"/api/", file)

	_, err := instances.Get(t.Context(), "one")
	require.Error(t, err, "no credential yet")
	require.NoError(t, os.WriteFile(file, []byte("first\n"), 0o600))
	instance, err := instances.Get(t.Context(), "one")
	require.NoError(t, err)
	require.Equal(t, "base", instance.LicenseId)

	require.NoError(t, os.WriteFile(file, []byte("second\n"), 0o600))
	require.NoError(t, instances.Update(t.Context(), "one", InputFrom(instance)))
	_, err = instances.Create(t.Context(), sdk.InstanceInput{Name: "Two"})
	require.NoError(t, err)
	all, err := instances.List(t.Context())
	require.NoError(t, err)
	require.Len(t, all, 1)
	_, err = instances.Get(t.Context(), "gone")
	require.True(t, IsNotFound(err))
	require.False(t, IsConflict(err))

	require.Equal(t, []string{
		"GET /api/instances/one Bearer first", "PUT /api/instances/one Bearer second", "POST /api/instances Bearer second",
		"GET /api/instances Bearer second", "GET /api/instances/gone Bearer second",
	}, got)
}

func TestInputFromDoesNotShareTheMetadata(t *testing.T) {
	metadata := map[string]any{"demo": true}
	input := InputFrom(sdk.Instance{Metadata: &metadata})
	input.Metadata["owner"] = "somebody"
	require.Len(t, metadata, 1)
	require.NotNil(t, InputFrom(sdk.Instance{}).Metadata)
}
