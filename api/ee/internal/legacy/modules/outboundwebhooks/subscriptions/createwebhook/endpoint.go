package createwebhook

import (
	"net/http"

	"github.com/gofiber/fiber/v3"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"

	kaitenfiber "github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/http/fiber"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/schema"
)

// RegisterEndpoint registers POST /webhooks, gated on write:webhooks.
func RegisterEndpoint(router fiber.Router, handler *Handler) {
	router.Post("/webhooks", kaitenfiber.RequireScope("write:webhooks"), func(c fiber.Ctx) error {
		var body schema.CreateWebhookInput
		if err := c.Bind().Body(&body); err != nil {
			return kaitenerrors.Validation("CreateWebhook.InvalidBody", "invalid request body")
		}

		webhook, err := handler.Handle(c.Context(), NewCommand(&body))
		if err != nil {
			return err
		}

		return c.Status(http.StatusCreated).JSON(webhook)
	})
}
