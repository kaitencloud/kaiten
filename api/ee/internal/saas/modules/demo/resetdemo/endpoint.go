package resetdemo

import (
	"net/http"

	"github.com/gofiber/fiber/v3"
)

// RegisterEndpoint registers POST /demo/reset. Responds 202 (poll
// GET /demo/status for completion); errors (401/403/409/500) surface
// through the app-level fiber error handler (RFC 9457).
func RegisterEndpoint(router fiber.Router, handler *Handler) {
	router.Post("/demo/reset", func(c fiber.Ctx) error {
		result, err := handler.Handle(c.Context())
		if err != nil {
			return err
		}

		return c.Status(http.StatusAccepted).JSON(result)
	})
}
