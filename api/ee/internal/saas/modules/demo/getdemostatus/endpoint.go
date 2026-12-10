package getdemostatus

import (
	"net/http"

	"github.com/gofiber/fiber/v3"
)

// RegisterEndpoint registers GET /demo/status.
//
// No scope check: every authenticated caller needs this to drive the demo
// banner, not just callers holding some elevated scope. Errors surface
// through the app-level fiber error handler (RFC 9457).
func RegisterEndpoint(router fiber.Router, handler *Handler) {
	router.Get("/demo/status", func(c fiber.Ctx) error {
		status, err := handler.Handle(c.Context())
		if err != nil {
			return err
		}

		return c.Status(http.StatusOK).JSON(status)
	})
}
