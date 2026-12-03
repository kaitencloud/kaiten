// Package clerk handles signed account-lifecycle deletions from Clerk.
// Create and update events are left to Core's JIT provisioning.
// Unified SaaS verifies the signature at receipt and invokes scoped Platform
// facades in process; the split rollback role uses Envoy ext_authz and the
// Platform HTTP API. Both transports use a configured Platform credential.
package clerk

import (
	"github.com/gofiber/fiber/v3"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/incomingwebhooks/clerk/common"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/incomingwebhooks/clerk/receiveevent"
)

// RegisterAPI registers /clerk/event on the /webhooks group. The caller must
// arrange signature verification before the event reaches this handler.
func RegisterAPI(router fiber.Router, deletes common.Deleter) {
	receiveevent.RegisterAPI(router, deletes)
}
