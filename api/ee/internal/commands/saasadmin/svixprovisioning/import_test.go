package svixprovisioning

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"sync/atomic"
	"testing"

	"github.com/stretchr/testify/require"
	svix "github.com/svix/svix-webhooks/go"
	"github.com/svix/svix-webhooks/go/models"
)

// Both endpoints are local fixtures: exercise the pinned Svix client's request
// without sending a catalogue write or a credential to a provider.
func TestReconcileReplacesOnlyWithNonemptySpec(t *testing.T) {
	const spec = `{"openapi":"3.1.0","webhooks":{"fixture.v1.created":{}}}`
	var imports atomic.Int32
	mux := http.NewServeMux()
	mux.HandleFunc("GET /openapi", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "" {
			t.Error("the service spec request must not send the Svix credential")
		}
		_, _ = fmt.Fprint(w, spec)
	})
	mux.HandleFunc("GET /empty", func(w http.ResponseWriter, r *http.Request) {
		_, _ = fmt.Fprint(w, `{"openapi":"3.1.0","webhooks":{}}`)
	})
	mux.HandleFunc("POST /api/v1/event-type/import/openapi", func(w http.ResponseWriter, r *http.Request) {
		imports.Add(1)
		var body models.EventTypeImportOpenApiIn
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Errorf("decode import request: %v", err)
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		if body.ReplaceAll == nil || !*body.ReplaceAll {
			t.Error("catalogue reconciliation must set replaceAll=true")
		}
		if body.SpecRaw == nil || *body.SpecRaw != spec {
			t.Error("catalogue reconciliation must send the fetched spec unchanged")
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = fmt.Fprint(w, `{}`)
	})
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	origin, err := url.Parse(server.URL)
	require.NoError(t, err)
	client, err := svix.New("fixture-only-token", &svix.SvixOptions{ServerUrl: origin, HTTPClient: server.Client()})
	require.NoError(t, err)

	n, err := importEventTypes(t.Context(), client, server.URL+"/openapi")
	require.NoError(t, err)
	require.Equal(t, 1, n)
	require.EqualValues(t, 1, imports.Load())

	_, err = importEventTypes(t.Context(), client, server.URL+"/empty")
	require.ErrorContains(t, err, "declares no webhooks")
	require.EqualValues(t, 1, imports.Load(), "empty spec must not trigger a second write")
}
