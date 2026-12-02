package gethistory

import (
	"net/http"

	"github.com/gofiber/fiber/v3"

	kaitenfiber "github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/http/fiber"
)

// RegisterEndpoint registers GET /webhooks/history, gated on read:webhooks.
func RegisterEndpoint(router fiber.Router, handler *Handler) {
	router.Get("/webhooks/history", kaitenfiber.RequireScope("read:webhooks"), func(c fiber.Ctx) error {
		history, err := handler.Handle(c.Context())
		if err != nil {
			return err
		}

		return c.Status(http.StatusOK).JSON(history)
	})
}
