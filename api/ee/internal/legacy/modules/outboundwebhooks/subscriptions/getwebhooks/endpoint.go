package getwebhooks

import (
	"net/http"

	"github.com/gofiber/fiber/v3"

	kaitenfiber "github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/http/fiber"
)

// RegisterEndpoint registers GET /webhooks, gated on read:webhooks.
func RegisterEndpoint(router fiber.Router, handler *Handler) {
	router.Get("/webhooks", kaitenfiber.RequireScope("read:webhooks"), func(c fiber.Ctx) error {
		webhooks, err := handler.Handle(c.Context())
		if err != nil {
			return err
		}

		return c.Status(http.StatusOK).JSON(webhooks)
	})
}
