package fiber

import (
	"github.com/gofiber/fiber/v3"
	apierrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
)

// RequireScope returns middleware that rejects requests whose principal
// lacks the given current Core-resolved scope (e.g. "write:webhooks"). Ported from kaiten's own
// internal/infrastructure/http/huma.RequireScope for modules here that
// don't forward to kaiten's API — kaiten's own scope check never runs for
// those, so this is the only enforcement they get.
func RequireScope(required string) fiber.Handler {
	return func(c fiber.Ctx) error {
		p, ok := principal.FromContext(c.Context())
		if !ok {
			return apierrors.Unauthorized("RequireScope.NoPrincipal", "no authenticated caller in context")
		}

		if !p.HasScope(required) {
			return apierrors.Forbidden("RequireScope.MissingScope", "missing required scope: "+required)
		}

		return c.Next()
	}
}
