package updatewebhook

import (
	"net/http"

	"github.com/gofiber/fiber/v3"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"

	kaitenfiber "github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/http/fiber"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/schema"
)

// RegisterEndpoint registers PUT /webhooks/{webhookId}, gated on write:webhooks.
func RegisterEndpoint(router fiber.Router, handler *Handler) {
	router.Put("/webhooks/:webhookId", kaitenfiber.RequireScope("write:webhooks"), func(c fiber.Ctx) error {
		var body schema.UpdateWebhookInput
		if err := c.Bind().Body(&body); err != nil {
			return kaitenerrors.Validation("UpdateWebhook.InvalidBody", "invalid request body")
		}

		webhook, err := handler.Handle(c.Context(), c.Params("webhookId"), NewCommand(&body))
		if err != nil {
			return err
		}

		return c.Status(http.StatusOK).JSON(webhook)
	})
}
