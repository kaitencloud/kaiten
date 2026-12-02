package resendwebhookmessage

import (
	"net/http"

	"github.com/gofiber/fiber/v3"

	kaitenfiber "github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/http/fiber"
)

// RegisterEndpoint registers POST /webhooks/{webhookId}/messages/{messageId}/resend,
// gated on write:webhooks. It takes no body and answers 202: Svix queues the
// attempt and delivers it later.
func RegisterEndpoint(router fiber.Router, handler *Handler) {
	router.Post("/webhooks/:webhookId/messages/:messageId/resend", kaitenfiber.RequireScope("write:webhooks"), func(c fiber.Ctx) error {
		resent, err := handler.Handle(c.Context(), c.Params("webhookId"), c.Params("messageId"))
		if err != nil {
			return err
		}

		return c.Status(http.StatusAccepted).JSON(resent)
	})
}
