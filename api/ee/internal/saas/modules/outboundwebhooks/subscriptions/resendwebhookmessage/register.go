package resendwebhookmessage

import (
	"github.com/gofiber/fiber/v3"
	svix "github.com/svix/svix-webhooks/go"
)

// NewUseCase creates a new ResendWebhookMessage handler with all dependencies wired.
func NewUseCase(svixClient *svix.Svix) *Handler {
	return NewHandler(svixClient)
}

// RegisterAPI registers the HTTP endpoint for this use case.
func (h *Handler) RegisterAPI(router fiber.Router) {
	RegisterEndpoint(router, h)
}
