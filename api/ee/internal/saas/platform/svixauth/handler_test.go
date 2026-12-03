package svixauth

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/stretchr/testify/require"
)

func newTestApp(webhooksSecretPath, clerkWebhookSecretPath string) *fiber.App {
	app := fiber.New()
	RegisterAPI(app, webhooksSecretPath, clerkWebhookSecretPath)
	return app
}

func postCheck(t *testing.T, app *fiber.App, path string, payload []byte, headers http.Header) *http.Response {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, path, bytes.NewReader(payload))
	for name, values := range headers {
		for _, v := range values {
			req.Header.Set(name, v)
		}
	}

	resp, err := app.Test(req)
	require.NoError(t, err)
	return resp
}

func TestCheck_AllowsValidSignature(t *testing.T) {
	t.Parallel()

	path := writeSecretFile(t, testSecret)
	app := newTestApp(path, "")

	payload := []byte(`{"type":"organization.deleted"}`)
	headers := signedRequest(t, testSecret, payload)

	resp := postCheck(t, app, "/internal/ext-authz/svix/webhooks", payload, headers)

	require.Equal(t, http.StatusOK, resp.StatusCode)
}

func TestRequireGuardsTheCallback(t *testing.T) {
	t.Parallel()
	app := fiber.New()
	path := "/webhooks/clerk/event"
	payload := []byte(`{"type":"organization.deleted"}`)
	verify := NewHandler(NewVerifier(writeSecretFile(t, testSecret)))
	app.Post(path, verify.Require, func(c fiber.Ctx) error { return c.SendStatus(fiber.StatusNoContent) })
	require.Equal(t, http.StatusUnauthorized, postCheck(t, app, path, payload, http.Header{}).StatusCode)
	require.Equal(t, http.StatusNoContent, postCheck(t, app, path, payload, signedRequest(t, testSecret, payload)).StatusCode)
}

func TestCheck_DeniesInvalidSignature(t *testing.T) {
	t.Parallel()

	path := writeSecretFile(t, testSecret)
	app := newTestApp(path, "")

	payload := []byte(`{"type":"organization.deleted"}`)
	headers := signedRequest(t, testSecret, payload)
	headers.Set("svix-signature", "v1,invalidsignature==")

	resp := postCheck(t, app, "/internal/ext-authz/svix/webhooks", payload, headers)

	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
}

func TestCheck_DeniesMalformedSigningKey(t *testing.T) {
	t.Parallel()

	app := newTestApp(writeSecretFile(t, "whsec_not-base64!"), "")
	payload := []byte(`{}`)
	resp := postCheck(t, app, "/internal/ext-authz/svix/webhooks", payload, signedRequest(t, testSecret, payload))
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
}

func TestCheck_AllowsValidSignatureOnPathPrefixSuffixedRoute(t *testing.T) {
	t.Parallel()

	// Envoy's ext_authz prepends its configured path to the original
	// client request's path rather than replacing it (no working
	// path_override in envoyproxy/envoy v1.31/v1.33) — this confirms the
	// wildcard route RegisterAPI also registers absorbs that suffix.
	path := writeSecretFile(t, testSecret)
	app := newTestApp(path, "")

	payload := []byte(`{"type":"organization.deleted"}`)
	headers := signedRequest(t, testSecret, payload)

	resp := postCheck(t, app, "/internal/ext-authz/svix/webhooks/webhooks/clerk/event", payload, headers)

	require.Equal(t, http.StatusOK, resp.StatusCode)
}

func TestCheck_DeniesMissingHeaders(t *testing.T) {
	t.Parallel()

	path := writeSecretFile(t, testSecret)
	app := newTestApp(path, "")

	resp := postCheck(t, app, "/internal/ext-authz/svix/webhooks", []byte(`{}`), http.Header{})

	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
}

func TestRegisterAPI_RouteNotRegisteredWhenSecretPathEmpty(t *testing.T) {
	t.Parallel()

	app := newTestApp("", "")

	req := httptest.NewRequest(http.MethodPost, "/internal/ext-authz/svix/webhooks", nil)
	resp, err := app.Test(req)
	require.NoError(t, err)

	require.Equal(t, http.StatusNotFound, resp.StatusCode, "an unconfigured secret path must not silently register a route that skips verification")
}

func TestRegisterAPI_ClerkWebhooksRouteUsesItsOwnSecret(t *testing.T) {
	t.Parallel()

	webhooksPath := writeSecretFile(t, testSecret)
	clerkSecret := "whsec_differentsecretforclerkwebhooksonly1"
	clerkPath := writeSecretFile(t, clerkSecret)
	app := newTestApp(webhooksPath, clerkPath)

	payload := []byte(`{"type":"organization.deleted"}`)
	headers := signedRequest(t, clerkSecret, payload)

	// Signed with the clerk-specific secret: must be allowed on the
	// clerk-webhooks route and denied on the generic webhooks route,
	// confirming the two routes are verified against distinct secrets --
	// same deliberate separation as Traefik's former clerk-wh-svix vs
	// generic svix middlewares.
	resp := postCheck(t, app, "/internal/ext-authz/svix/clerk-webhooks", payload, headers)
	require.Equal(t, http.StatusOK, resp.StatusCode)

	headers = signedRequest(t, clerkSecret, payload)
	resp = postCheck(t, app, "/internal/ext-authz/svix/webhooks", payload, headers)
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
}
