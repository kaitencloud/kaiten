package getwebhookmessages

import (
	"net/http"

	"github.com/gofiber/fiber/v3"

	kaitenfiber "github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/http/fiber"
)

// RegisterEndpoint registers GET /webhooks/{webhookId}/messages?limit=&withAttempts=,
// gated on read:webhooks. The answer describes a customer's deliveries, so
// nothing between here and the caller may keep it.
func RegisterEndpoint(router fiber.Router, handler *Handler) {
	router.Get("/webhooks/:webhookId/messages", kaitenfiber.RequireScope("read:webhooks"), func(c fiber.Ctx) error {
		c.Set(fiber.HeaderCacheControl, "no-store")

		messages, err := handler.Handle(c.Context(), c.Params("webhookId"), Query{
			Limit:        c.Query("limit"),
			WithAttempts: c.Query("withAttempts"),
		})
		if err != nil {
			return err
		}

		return c.Status(http.StatusOK).JSON(messages)
	})
}
