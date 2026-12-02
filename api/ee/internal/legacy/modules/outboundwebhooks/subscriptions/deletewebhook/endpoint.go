package deletewebhook

import (
	"net/http"

	"github.com/gofiber/fiber/v3"

	kaitenfiber "github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/http/fiber"
)

// RegisterEndpoint registers DELETE /webhooks/{webhookId}, gated on write:webhooks.
func RegisterEndpoint(router fiber.Router, handler *Handler) {
	router.Delete("/webhooks/:webhookId", kaitenfiber.RequireScope("write:webhooks"), func(c fiber.Ctx) error {
		if err := handler.Handle(c.Context(), c.Params("webhookId")); err != nil {
			return err
		}

		return c.SendStatus(http.StatusNoContent)
	})
}
