// Package clerk serves the optional private Clerk gateway signature check.
package clerk

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/gofiber/fiber/v3"

	"github.com/kaitencloud/kaiten/api/ee/internal/cloudops/svixsig"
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
		return c.Status(verifyRequest(ctx, c, verifier)).Send(nil)
	}
	internal.Post(GatewayCheckPath, check)
	internal.Post(GatewayCheckPath+EventPath, check)
}

const verificationBudget = 5 * time.Second

// Verify the raw body and the gateway-forwarded headers before allowing proxying.
func verifyRequest(ctx context.Context, c fiber.Ctx, verifier Verifier) int {
	body := c.BodyRaw()
	if len(body) > maxBodyBytes {
		return fiber.StatusRequestEntityTooLarge
	}
	sig := Signature{
		ID:        singleHeader(c, "svix-id"),
		Timestamp: singleHeader(c, "svix-timestamp"),
		Value:     singleHeader(c, "svix-signature"),
	}
	if !providerID(sig.ID, "msg_") || sig.Timestamp == "" || sig.Value == "" {
		return fiber.StatusUnauthorized
	}
	err := verifier.VerifyClerk(ctx, body, sig)
	switch {
	case ctx.Err() != nil:
		return fiber.StatusServiceUnavailable
	case errors.Is(err, ErrSignature):
		return fiber.StatusUnauthorized
	case err != nil:
		return fiber.StatusServiceUnavailable
	default:
		return fiber.StatusOK
	}
}

const maxBodyBytes = svixsig.MaxBodyBytes

var ErrSignature = errors.New("Clerk signature rejected")

type Signature struct {
	ID, Timestamp, Value string
}

// Verifier is configured with a key for only one Clerk instance and checks
// the original body, delivery ID, timestamp window and signed digest. The
// implementation must not select the key from request data or trust a gateway
// header as proof. Only a signature failure returns ErrSignature; dependency
// failures must be reported separately and remain retryable to the provider.
type Verifier interface {
	VerifyClerk(context.Context, []byte, Signature) error
}

func singleHeader(c fiber.Ctx, key string) string {
	values := c.Request().Header.PeekAll(key)
	if len(values) != 1 {
		return ""
	}
	return string(values[0])
}

func providerID(id, prefix string) bool {
	value, ok := strings.CutPrefix(id, prefix)
	if !ok || value == "" || len(id) > 128 {
		return false
	}
	for _, c := range value {
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '_' || c == '-') {
			return false
		}
	}
	return true
}
