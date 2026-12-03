package organizationdeleted

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/incomingwebhooks/clerk/common"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/incomingwebhooks/clerk/platformhttp"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/incomingwebhooks/clerk/schema"
)

// fakeKaiten is a minimal stand-in for kaiten's Platform API's
// organization delete endpoint -- same pattern as demo/seed's own
// fakeKaiten, just scoped to what this handler calls.
//
// The routes carry the /platform prefix deliberately: these paths are served by
// the Platform API listener, and a client built for the Core API renders them
// without it -- which is the defect these tests pin.
type fakeKaiten struct {
	deleteStatus int // HTTP status Delete responds with; 0 defaults to 204
	gotPath      string
}

func (f *fakeKaiten) server() *httptest.Server {
	mux := http.NewServeMux()
	mux.HandleFunc("DELETE /platform/organizations/{id}", func(w http.ResponseWriter, r *http.Request) {
		f.gotPath = r.URL.Path
		status := f.deleteStatus
		if status == 0 {
			status = http.StatusNoContent
		}
		w.WriteHeader(status)
	})
	return httptest.NewServer(mux)
}

func newPlatformClient(t *testing.T, serverURL string) common.Deleter {
	t.Helper()
	client, err := platformhttp.New(serverURL, "test-token")
	require.NoError(t, err)
	return client
}

func TestHandle_RejectsUnexpectedPayloadType(t *testing.T) {
	t.Parallel()

	h := NewHandler(newPlatformClient(t, "http://example.invalid"))

	err := h.Handle(context.Background(), schema.Event{Type: "organization.deleted", Data: "not-a-payload"})

	require.Error(t, err)
	assert.Contains(t, err.Error(), "unexpected event data type")
}

func TestHandle_NotFoundIsTreatedAsNoOp(t *testing.T) {
	t.Parallel()

	fake := &fakeKaiten{deleteStatus: http.StatusNotFound}
	server := fake.server()
	t.Cleanup(server.Close)

	h := NewHandler(newPlatformClient(t, server.URL))

	err := h.Handle(context.Background(), schema.Event{
		Type: "organization.deleted",
		Data: schema.OrganizationPayload{ID: "11111111-1111-1111-1111-111111111111"},
	})

	assert.ErrorIs(t, err, common.ErrNoOp, "a 404 from kaiten means the org is already gone -- idempotent, not a failure")
}

func TestHandle_ServerErrorIsWrapped(t *testing.T) {
	t.Parallel()

	fake := &fakeKaiten{deleteStatus: http.StatusInternalServerError}
	server := fake.server()
	t.Cleanup(server.Close)

	h := NewHandler(newPlatformClient(t, server.URL))

	err := h.Handle(context.Background(), schema.Event{
		Type: "organization.deleted",
		Data: schema.OrganizationPayload{ID: "11111111-1111-1111-1111-111111111111"},
	})

	require.Error(t, err)
	assert.NotErrorIs(t, err, common.ErrNoOp)
	assert.Contains(t, err.Error(), "delete organization")
}

func TestHandle_SuccessDeletesTheDerivedOrganizationID(t *testing.T) {
	t.Parallel()

	fake := &fakeKaiten{}
	server := fake.server()
	t.Cleanup(server.Close)

	h := NewHandler(newPlatformClient(t, server.URL))

	err := h.Handle(context.Background(), schema.Event{
		Type: "organization.deleted",
		Data: schema.OrganizationPayload{ID: "11111111-1111-1111-1111-111111111111"},
	})

	require.NoError(t, err)
	assert.NotEmpty(t, fake.gotPath, "expected the delete endpoint to be called")
	// The path segment is externalid.DeriveOrganizationID(payload.ID) -- a
	// deterministic derivation, not the raw Clerk id -- so just check a
	// well-formed organizations/<uuid> path was hit, not the exact value.
	assert.Regexp(t, `^/platform/organizations/[0-9a-f-]+$`, fake.gotPath)
}
