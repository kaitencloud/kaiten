package getwebhook

import (
	"net/http"

	"github.com/gofiber/fiber/v3"

	kaitenfiber "github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/http/fiber"
)

// RegisterEndpoint registers GET /webhooks/{webhookId}, gated on read:webhooks.
func RegisterEndpoint(router fiber.Router, handler *Handler) {
	router.Get("/webhooks/:webhookId", kaitenfiber.RequireScope("read:webhooks"), func(c fiber.Ctx) error {
		webhook, err := handler.Handle(c.Context(), c.Params("webhookId"))
		if err != nil {
			return err
		}

		return c.Status(http.StatusOK).JSON(webhook)
	})
}
