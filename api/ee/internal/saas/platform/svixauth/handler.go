package svixauth

import (
	"errors"
	"log/slog"
	"net/http"

	"github.com/gofiber/fiber/v3"
)

// Handler adapts a Verifier to Envoy's ext_authz HTTP check-request
// contract: 200 (empty body) allows the real request through, any
// non-2xx (401 here) denies it before it ever reaches a backend.
type Handler struct {
	verifier *Verifier
}

// NewHandler builds a Handler backed by verifier.
func NewHandler(verifier *Verifier) *Handler {
	return &Handler{verifier: verifier}
}

// Check is the Fiber handler Envoy's ext_authz filter calls. Envoy's
// SecurityPolicy config forwards svix-id/svix-timestamp/svix-signature as
// headersToBackend and the original request body.
func (h *Handler) Check(c fiber.Ctx) error {
	if h.verify(c) != nil {
		return c.SendStatus(fiber.StatusUnauthorized)
	}
	return c.SendStatus(fiber.StatusOK)
}

// Require verifies the actual callback request before a privileged handler
// runs, including when the in-cluster service is reached without the gateway.
func (h *Handler) Require(c fiber.Ctx) error {
	err := h.verify(c)
	switch {
	case errors.Is(err, errSigningKeyUnavailable):
		return c.SendStatus(fiber.StatusServiceUnavailable)
	case err != nil:
		return c.SendStatus(fiber.StatusUnauthorized)
	default:
		return c.Next()
	}
}

func (h *Handler) verify(c fiber.Ctx) error {
	headers := http.Header{}
	headers.Set("svix-id", c.Get("svix-id"))
	headers.Set("svix-timestamp", c.Get("svix-timestamp"))
	headers.Set("svix-signature", c.Get("svix-signature"))

	err := h.verifier.Verify(c.Body(), headers)
	if err != nil {
		slog.WarnContext(c.Context(), "Svix callback verification failed", "error", err)
	}
	return err
}

// RegisterAPI registers an Envoy ext_authz check route under
// /internal/ext-authz/svix for each secret path that's configured — same
// "optional, warn and skip" pattern as saas-api's other conditionally
// registered modules (see server.go). A route whose secret path is empty
// isn't registered at all, since Envoy's SecurityPolicy would have
// nothing valid to call and getting a 404 from a route that silently
// skipped verification would be worse than Envoy's own ext_authz call
// failing loudly.
//
// Each check is registered at both the bare path and a wildcard-suffixed
// one: neither raw Envoy's ext_authz HttpService nor Envoy Gateway's
// SecurityPolicy.extAuth.http.path can point the check request at a fixed
// path outright — confirmed directly against envoyproxy/envoy v1.31/v1.33
// (there's no working path_override in either): both only support
// path_prefix/path semantics, which PREPEND this path to the original
// client request's path (e.g. "/internal/ext-authz/svix/clerk-webhooks" +
// "/webhooks/clerk/event" -> ".../clerk-webhooks/webhooks/clerk/event").
// The wildcard route absorbs that suffix; the bare path stays registered
// too in case a future Envoy version's path_override (or a differently
// exact-path-shaped ext_authz frontend) sends the fixed path unmodified.
func RegisterAPI(router fiber.Router, webhooksSecretPath, clerkWebhookSecretPath string) {
	group := router.Group("/internal/ext-authz/svix")

	if webhooksSecretPath != "" {
		handler := NewHandler(NewVerifier(webhooksSecretPath)).Check
		group.Post("/webhooks", handler)
		group.Post("/webhooks/*", handler)
	} else {
		slog.Warn("SAAS_API_WEBHOOKS_SVIX_SIGNING_SECRET_PATH not set, ext_authz svix webhooks check not registered")
	}

	if clerkWebhookSecretPath != "" {
		handler := NewHandler(NewVerifier(clerkWebhookSecretPath)).Check
		group.Post("/clerk-webhooks", handler)
		group.Post("/clerk-webhooks/*", handler)
	} else {
		slog.Warn("SAAS_API_CLERK_WEBHOOK_SVIX_SIGNING_SECRET_PATH not set, ext_authz svix clerk-webhooks check not registered")
	}
}
