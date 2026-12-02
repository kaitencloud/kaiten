package subscriptions

import (
	"context"
	"log/slog"

	"github.com/gofiber/fiber/v3"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/dogfooding"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
)

// EntitlementSlug is the KbK catalogue's monthly quota of webhook events. The same
// entitlement decides whether an organization may configure webhooks at all: a
// licence that grants it 0 events allows none to be published, so there is nothing
// to configure an endpoint for. Any other grant, unlimited included, serves the
// routes; how many events are then sent is delivery's count -- see delivery.Quota.
const EntitlementSlug = dogfooding.WebhookEntitlementSlug

// Entitlements answers whether an organization's licence grants it any webhook
// events -- internal/infrastructure/entitlementcheck, against the KbK.
type Entitlements interface {
	Entitled(ctx context.Context, externalOrganizationID, entitlementSlug string) (bool, error)
}

// requireEntitlement refuses every /webhooks route to an organization whose licence
// grants no webhook events, and to one whose licence could not be read.
//
// One middleware in front of the whole module rather than a check per handler: the
// licence decides whether the organization has webhooks at all, not which of them it
// may touch, so no route may be served without it -- the history included. The
// console reads the answer the same way, from GET /webhooks: it shows the webhooks
// pages only where that list answers.
//
// Two refusals, because they mean different things to whoever reads them. 403 is the
// licence saying no, which a user acts on by changing plan. 503 is the KbK not
// answering, which is retried: saying "not included" to an organization whose licence
// could not be read would send it to sales about a feature it may well have paid for.
func requireEntitlement(entitlements Entitlements) fiber.Handler {
	return func(c fiber.Ctx) error {
		ctx := c.Context()

		p, ok := principal.FromContext(ctx)
		if !ok {
			return kaitenerrors.Unauthorized("Webhooks.MissingPrincipal", "no authenticated caller in context")
		}

		entitled, err := entitlements.Entitled(ctx, p.ExternalOrganizationID, EntitlementSlug)
		if err != nil {
			slog.ErrorContext(ctx, "webhooks entitlement could not be verified, refusing the request",
				"external_organization_id", p.ExternalOrganizationID,
				"entitlement_slug", EntitlementSlug,
				"error", err)

			return kaitenerrors.Unavailable(
				"Webhooks.EntitlementVerificationUnavailable",
				"Webhooks entitlement could not be verified. Please retry.",
			)
		}

		if !entitled {
			return kaitenerrors.Forbidden(
				"Webhooks.NotEntitled",
				"This organization's licence allows no webhook events",
			)
		}

		return c.Next()
	}
}
