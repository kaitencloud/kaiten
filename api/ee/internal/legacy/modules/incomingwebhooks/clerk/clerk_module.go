// Package clerk is the inbound counterpart to outboundwebhooks — Clerk
// (kaiten's SaaS identity provider) pushing account-lifecycle state into
// kaiten, rather than kaiten pushing events out. Ported from kaiten's
// former internal/modules/webhooks/clerk, trimmed to delete-only: JIT
// provisioning (api/pkg/externalid + kaiten's own internal/platform/jit)
// now fully supersedes the create/update handlers that used to live here
// (a new organization/user/membership materializes itself on first
// authenticated request, deterministically, from the JWT claims) — only
// delete still needs an explicit handler, since nothing else tells kaiten
// an account was removed.
//
// Unlike outboundwebhooks, this module never calls kaiten's own internal
// packages (kaiten's internal/ Go visibility rule forbids it anyway) — it
// calls kaiten's PLATFORM API via sdk-go, using a platform credential
// scoped to delete:organizations, delete:memberships, and delete:users.
//
// The Platform API, specifically: organizations, users and memberships are
// administered on kaiten's second listener, and the Core listener actively
// refuses a platform credential. This module used to hold an sdk.Client
// pointed at the Core base URL, which is a combination that cannot work in
// either direction — the wrong host for those paths and the wrong listener
// for that credential — so every deletion event it received failed. It
// holds an sdk.PlatformClient built against KAITEN_PLATFORM_API_URL now.
//
// Trust boundary: verified upstream by Envoy's ext_authz filter calling
// this same process's own internal/platform/svixauth check endpoint
// (SVIX_SIGNING_SECRET) — not re-verified here.
package clerk

import (
	"github.com/gofiber/fiber/v3"
	sdk "github.com/kaitencloud/sdk-go"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/incomingwebhooks/clerk/receiveevent"
)

// RegisterAPI registers the /clerk/event webhook route on router (expected
// to be a /webhooks group, same path shape kaiten's own server used:
// /webhooks/clerk/event).
func RegisterAPI(router fiber.Router, kaitenClient *sdk.PlatformClient) {
	receiveevent.RegisterAPI(router, kaitenClient)
}
