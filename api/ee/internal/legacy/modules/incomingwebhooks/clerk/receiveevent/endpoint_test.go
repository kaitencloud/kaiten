package receiveevent

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/incomingwebhooks/clerk/common"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/incomingwebhooks/clerk/schema"
)

// fakeHandler is a test double for common.Handler, letting these tests
// exercise RegisterEndpoint's own dispatch/status-mapping logic without any
// of the real delete handlers (and their kaiten API calls) in play.
type fakeHandler struct {
	err error
}

func (f *fakeHandler) Handle(_ context.Context, _ schema.Event) error {
	return f.err
}

func newTestApp(handlers map[string]common.Handler) *fiber.App {
	app := fiber.New()
	RegisterEndpoint(app, handlers)
	return app
}

func postEvent(t *testing.T, app *fiber.App, eventType string) *http.Response {
	t.Helper()
	body := []byte(`{"object":"event","type":"` + eventType + `","data":{}}`)
	req := httptest.NewRequest(http.MethodPost, "/clerk/event", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")

	resp, err := app.Test(req)
	require.NoError(t, err)
	return resp
}

func TestRegisterEndpoint_UnknownEventTypeIsDroppedNotErrored(t *testing.T) {
	t.Parallel()

	// No handler at all is registered for "organization.created" -- Clerk
	// still sends it (JIT provisioning covers it), so it must be accepted
	// and dropped, not treated as a routing failure.
	app := newTestApp(map[string]common.Handler{})

	resp := postEvent(t, app, "organization.created")

	assert.Equal(t, http.StatusNoContent, resp.StatusCode)
}

func TestRegisterEndpoint_HandlerSuccessReturns200(t *testing.T) {
	t.Parallel()

	app := newTestApp(map[string]common.Handler{
		"organization.deleted": &fakeHandler{},
	})

	resp := postEvent(t, app, "organization.deleted")

	assert.Equal(t, http.StatusOK, resp.StatusCode)
}

func TestRegisterEndpoint_HandlerNoOpReturns204(t *testing.T) {
	t.Parallel()

	app := newTestApp(map[string]common.Handler{
		"organization.deleted": &fakeHandler{err: common.ErrNoOp},
	})

	resp := postEvent(t, app, "organization.deleted")

	assert.Equal(t, http.StatusNoContent, resp.StatusCode, "ErrNoOp must map to 204, same as an unhandled event type -- both mean 'nothing to do'")
}

func TestRegisterEndpoint_HandlerErrorPropagatesAsFailure(t *testing.T) {
	t.Parallel()

	app := newTestApp(map[string]common.Handler{
		"organization.deleted": &fakeHandler{err: errors.New("kaiten unavailable")},
	})

	resp := postEvent(t, app, "organization.deleted")

	// A real (non-ErrNoOp) failure must not be swallowed as a 2xx/204 --
	// Svix needs a non-success status to know to retry the delivery.
	assert.True(t, resp.StatusCode >= 400, "expected a failure status, got %d", resp.StatusCode)
}
