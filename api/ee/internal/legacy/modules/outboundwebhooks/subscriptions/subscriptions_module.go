// Package subscriptions is the customer-facing API for configuring
// outbound webhook subscriptions -- ported from kaiten's own
// internal/modules/outwebhooks. It talks directly to Svix using the
// caller's (internal) organization id as the Svix application id and performs
// Svix operations locally. write:webhooks/read:webhooks enforcement
// uses current grants resolved by authentication through this deployment's Core
// GET /authorization API, never grants from the caller's JWT.
//
// It also reads the KbK for the organization's licence: every
// route refuses an organization whose licence grants it no webhook events -- see
// requireEntitlement. Past that an endpoint costs nothing, so an organization
// creates as many as it likes; what the licence counts is the events published to
// them, in the delivery module -- see delivery.Quota.
package subscriptions

import (
	"github.com/gofiber/fiber/v3"
	svix "github.com/svix/svix-webhooks/go"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/createwebhook"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/deletewebhook"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/gethistory"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/getwebhook"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/getwebhookmessage"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/getwebhookmessages"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/getwebhooks"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/resendwebhookmessage"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/updatewebhook"
)

// UseCases aggregates all use cases for the outbound webhook subscriptions module.
type UseCases struct {
	CreateWebhook *createwebhook.Handler
	GetWebhooks   *getwebhooks.Handler
	GetHistory    *gethistory.Handler
	GetWebhook    *getwebhook.Handler
	UpdateWebhook *updatewebhook.Handler
	DeleteWebhook *deletewebhook.Handler

	GetWebhookMessages   *getwebhookmessages.Handler
	GetWebhookMessage    *getwebhookmessage.Handler
	ResendWebhookMessage *resendwebhookmessage.Handler

	entitlements Entitlements
}

// NewUseCases creates a new UseCases instance with all use cases initialized.
// entitlements reads the licence every route is gated on; see requireEntitlement.
func NewUseCases(svixClient *svix.Svix, entitlements Entitlements) *UseCases {
	return &UseCases{
		CreateWebhook: createwebhook.NewUseCase(svixClient),
		GetWebhooks:   getwebhooks.NewUseCase(svixClient),
		GetHistory:    gethistory.NewUseCase(svixClient),
		GetWebhook:    getwebhook.NewUseCase(svixClient),
		UpdateWebhook: updatewebhook.NewUseCase(svixClient),
		DeleteWebhook: deletewebhook.NewUseCase(svixClient),

		GetWebhookMessages:   getwebhookmessages.NewUseCase(svixClient),
		GetWebhookMessage:    getwebhookmessage.NewUseCase(svixClient),
		ResendWebhookMessage: resendwebhookmessage.NewUseCase(svixClient),

		entitlements: entitlements,
	}
}

// RegisterAPI registers all HTTP endpoints for the outbound webhook
// subscriptions module. GetHistory ("/webhooks/history") is registered
// before GetWebhook ("/webhooks/:webhookId") to keep the same precedence
// kaiten's own module used, in case that ever matters for a given router.
// The delivery routes ("/webhooks/:webhookId/messages" and below) have three
// or more segments, so they can collide with neither and come last.
//
// The licence check is registered first, on the /webhooks prefix, so it runs
// before every route below and nothing else under router: Fiber matches a
// middleware prefix on segment boundaries.
func (uc *UseCases) RegisterAPI(router fiber.Router) {
	router.Use("/webhooks", requireEntitlement(uc.entitlements))
	uc.CreateWebhook.RegisterAPI(router)
	uc.GetWebhooks.RegisterAPI(router)
	uc.GetHistory.RegisterAPI(router)
	uc.GetWebhook.RegisterAPI(router)
	uc.UpdateWebhook.RegisterAPI(router)
	uc.DeleteWebhook.RegisterAPI(router)
	uc.GetWebhookMessages.RegisterAPI(router)
	uc.GetWebhookMessage.RegisterAPI(router)
	uc.ResendWebhookMessage.RegisterAPI(router)
}
