package unlinkfeaturefromentitlement

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/outbox"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

const operation = "UnlinkFeatureFromEntitlement"

type UseCase struct {
	deps   catalogue.Deps
	outbox *outbox.ScopedRepository
}

func NewUseCase(deps catalogue.Deps) *UseCase {
	return &UseCase{deps: deps, outbox: outbox.NewScopedRepository(deps.Uof)}
}

// Execute ends the live link of a Feature and an entitlement, under the
// entitlement's lock and then the Feature's: the entitlement's deletion takes
// them in that order too, and the other way round would deadlock with it. The
// link keeps the entitlement's slug and name as they are at the instant it
// ends; its UNLINKED entry carries them, and FEATURE_LINKED_ENTITLEMENTS_CHANGED
// announces it, all dated by that instant.
func (u *UseCase) Execute(ctx context.Context, slug, entitlementSlug string) error {
	user, err := u.deps.Caller(ctx)
	if err != nil {
		return err
	}
	ctx = u.deps.AIPolicy.Resolve(ctx, user.OrganizationID)
	return u.deps.Uof.Transact(ctx, func(ctx context.Context) error {
		q := u.deps.Queries(ctx)
		entitlement, ok, err := catalogue.LockEntitlement(ctx, q, user.OrganizationID, entitlementSlug)
		if err != nil {
			return err
		}
		locked, err := catalogue.Lock(ctx, q, user.OrganizationID, slug, operation)
		if err != nil {
			return err
		}
		// Checked after the Feature's lock so that an unknown Feature is
		// the answer when both are unknown.
		if !ok {
			return entitlementNotFound(entitlementSlug)
		}
		// An AI credit entitlement is offered, and so unlinked, as the
		// entitlement routes offer it.
		if err := u.deps.AIPolicy.RequireType(ctx, entitlement.Type); err != nil {
			return err
		}
		held, err := q.GetLiveEntitlementLinkOfFeature(ctx, db.GetLiveEntitlementLinkOfFeatureParams{
			OrganizationID: user.OrganizationID, FeatureID: locked.ID, EntitlementID: entitlement.ID,
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return apierrors.NotFoundf(operation+".NotLinked", "Feature %q is not linked to entitlement %q", slug, entitlementSlug)
		}
		if err != nil {
			return err
		}

		at, err := catalogue.Now(ctx, q)
		if err != nil {
			return err
		}
		_, err = q.EndEntitlementLink(ctx, db.EndEntitlementLinkParams{
			At: catalogue.Timestamp(at), EntitlementSlug: &entitlement.Slug, EntitlementName: &entitlement.Name,
			OrganizationID: user.OrganizationID, UserID: user.ID, ID: held,
		})
		if err != nil {
			return catalogue.WriteError(err)
		}
		entry, err := catalogue.Record(ctx, q, user.OrganizationID, user.ID, locked.ID, at,
			catalogue.EntitlementLinkEntry(schema.LinkUnlinked, entitlement.Entitlement))
		if catalogue.EntitlementGone(err) {
			return entitlementNotFound(entitlementSlug)
		}
		if err != nil {
			return err
		}
		feature, err := catalogue.Get(ctx, q, user.OrganizationID, slug, operation)
		if err != nil {
			return err
		}
		return catalogue.Announce(ctx, u.outbox, user.OrganizationID, events.FeatureLinkedEntitlementsChanged, schema.FeatureChanged{Feature: feature, Entry: entry}, at)
	})
}

func entitlementNotFound(slug string) error {
	return apierrors.NotFoundf(operation+".EntitlementNotFound", "Entitlement %q not found", slug)
}
