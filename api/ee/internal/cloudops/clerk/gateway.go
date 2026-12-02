package clerk

import (
	"context"
	"errors"
	"time"

	"github.com/gofiber/fiber/v3"
)

const (
	EventPath        = "/webhooks/clerk/event"
	GatewayCheckPath = "/internal/ext-authz/svix/clerk-webhooks"
)

// RegisterGatewayCheck installs only the Clerk signature check. Mount it on a
// private listener reachable by the gateway, never on the tenant router. A 200
// allows forwarding; it does not authenticate the event to a business handler
// or accept it durably. The receiver still verifies the original signature.
func RegisterGatewayCheck(internal fiber.Router, verifier Verifier) {
	check := func(c fiber.Ctx) error {
		c.Set(fiber.HeaderCacheControl, "no-store")
		// Envoy prepends the configured path. Permit only the retained receiver
		// path (or a fixed-path front end), not a catch-all for other callbacks.
		switch string(c.Request().URI().PathOriginal()) {
		case GatewayCheckPath, GatewayCheckPath + EventPath:
		default:
			return c.Status(fiber.StatusNotFound).Send(nil)
		}
		if verifier == nil {
			return c.Status(fiber.StatusServiceUnavailable).Send(nil)
		}
		ctx, cancel := context.WithTimeout(c.Context(), verificationBudget)
		defer cancel()
		status, _ := verifyRequest(ctx, c, verifier)
		return c.Status(status).Send(nil)
	}
	internal.Post(GatewayCheckPath, check)
	internal.Post(GatewayCheckPath+EventPath, check)
}

const verificationBudget = 5 * time.Second

// Both gateway and receiver verify the same raw bytes and headers, with the
// same size bound. A nonempty delivery ID is returned only on success.
func verifyRequest(ctx context.Context, c fiber.Ctx, verifier Verifier) (status int, deliveryID string) {
	body := c.BodyRaw()
	if len(body) > maxBodyBytes {
		return fiber.StatusRequestEntityTooLarge, ""
	}
	sig := Signature{
		ID:        singleHeader(c, "svix-id"),
		Timestamp: singleHeader(c, "svix-timestamp"),
		Value:     singleHeader(c, "svix-signature"),
	}
	if !providerID(sig.ID, "msg_") || sig.Timestamp == "" || sig.Value == "" {
		return fiber.StatusUnauthorized, ""
	}
	err := verifier.VerifyClerk(ctx, body, sig)
	switch {
	case ctx.Err() != nil:
		return fiber.StatusServiceUnavailable, ""
	case errors.Is(err, ErrSignature):
		return fiber.StatusUnauthorized, ""
	case err != nil:
		return fiber.StatusServiceUnavailable, ""
	default:
		return fiber.StatusOK, sig.ID
	}
}
