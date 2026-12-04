package svixauth

import (
	"bytes"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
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
	t.Cleanup(func() { _ = resp.Body.Close() })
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
	const path = "/webhooks/clerk/event"
	payload := []byte(`{"type":"organization.deleted"}`)
	valid := signedRequest(t, testSecret, payload)
	invalid := valid.Clone()
	invalid.Set("svix-signature", "v1,invalidsignature==")
	goodKey := writeSecretFile(t, testSecret)
	for _, tc := range []struct {
		name, keyFile string
		headers       http.Header
		want          int
	}{
		{"valid", goodKey, valid, http.StatusNoContent},
		{"missing headers", goodKey, nil, http.StatusUnauthorized},
		{"invalid signature", goodKey, invalid, http.StatusUnauthorized},
		{"missing key", filepath.Join(t.TempDir(), "missing"), valid, http.StatusServiceUnavailable},
		{"empty key", writeSecretFile(t, ""), valid, http.StatusServiceUnavailable},
		{"prefix only", writeSecretFile(t, "whsec_"), valid, http.StatusServiceUnavailable},
		{"malformed key", writeSecretFile(t, "whsec_not-base64!"), valid, http.StatusServiceUnavailable},
	} {
		t.Run(tc.name, func(t *testing.T) {
			app := fiber.New()
			called := make(chan struct{}, 1)
			verify := NewHandler(NewVerifier(tc.keyFile))
			app.Post(path, verify.Require, func(c fiber.Ctx) error {
				called <- struct{}{}
				return c.SendStatus(fiber.StatusNoContent)
			})
			resp := postCheck(t, app, path, payload, tc.headers)
			require.Equal(t, tc.want, resp.StatusCode)
			if tc.want == http.StatusNoContent {
				require.Len(t, called, 1)
			} else {
				require.Empty(t, called)
			}
			if tc.want == http.StatusServiceUnavailable {
				body, err := io.ReadAll(resp.Body)
				require.NoError(t, err)
				require.Equal(t, http.StatusText(tc.want), string(body))
			}
		})
	}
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
