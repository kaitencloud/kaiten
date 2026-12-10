package receiveevent

import (
	"github.com/gofiber/fiber/v3"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/incomingwebhooks/clerk/common"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/incomingwebhooks/clerk/organizationdeleted"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/incomingwebhooks/clerk/organizationmembershipdeleted"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/incomingwebhooks/clerk/userdeleted"
)

// useCaseFactories maps event types to their handler factory functions.
// Delete-only — see schema/event.go's package doc comment for why
// create/update aren't here.
var useCaseFactories = map[string]func(common.Deleter) common.Handler{
	"organization.deleted":           organizationdeleted.NewUseCase,
	"organizationMembership.deleted": organizationmembershipdeleted.NewUseCase,
	"user.deleted":                   userdeleted.NewUseCase,
}

// RegisterAPI registers the webhook endpoint and initializes all event handlers.
func RegisterAPI(router fiber.Router, deletes common.Deleter) {
	handlers := make(map[string]common.Handler)
	for eventType, factory := range useCaseFactories {
		handlers[eventType] = factory(deletes)
	}

	RegisterEndpoint(router, handlers)
}
