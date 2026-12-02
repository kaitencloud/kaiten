package getwebhookmessage

import (
	"net/http"

	"github.com/gofiber/fiber/v3"

	kaitenfiber "github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/http/fiber"
)

// RegisterEndpoint registers GET /webhooks/{webhookId}/messages/{messageId},
// gated on read:webhooks. The answer holds customer data (the event's payload,
// the endpoint's response), so nothing between here and the caller may keep it.
func RegisterEndpoint(router fiber.Router, handler *Handler) {
	router.Get("/webhooks/:webhookId/messages/:messageId", kaitenfiber.RequireScope("read:webhooks"), func(c fiber.Ctx) error {
		c.Set(fiber.HeaderCacheControl, "no-store")

		message, err := handler.Handle(c.Context(), c.Params("webhookId"), c.Params("messageId"))
		if err != nil {
			return err
		}

		return c.Status(http.StatusOK).JSON(message)
	})
}
