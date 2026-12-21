package linkfeaturetoentitlement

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

const operation = "LinkFeatureToEntitlement"

type UseCase struct {
	deps   catalogue.Deps
	outbox *outbox.ScopedRepository
}

func NewUseCase(deps catalogue.Deps) *UseCase {
	return &UseCase{deps: deps, outbox: outbox.NewScopedRepository(deps.Uof)}
}

// Execute sets the link of a Feature and an entitlement, under the
// entitlement's lock and then the Feature's.
//
//   - No live link of the pair: it is made (LINKED).
//   - A live link of the pair: nothing is written and nothing is announced.
//
// An entitlement can be linked to any number of Features, so another Feature's
// link of it is no obstacle. What it writes is the link, its history entry and
// FEATURE_LINKED_ENTITLEMENTS_CHANGED, all dated by the one instant read after
// the locks.
//
// The entitlement is locked first, then the Feature: the entitlement's
// deletion takes the entitlement's row and then the Features linked to it, and
// a write taking them the other way round would deadlock with it. An
// entitlement deleted first is one that was never there; one deleted after
// waits for this write. The foreign keys' refusal is answered the same way, as
// a safety net.
func (u *UseCase) Execute(ctx context.Context, slug, entitlementSlug string) (*schema.FeatureEntitlementLink, error) {
	user, err := u.deps.Caller(ctx)
	if err != nil {
		return nil, err
	}
	ctx = u.deps.AIPolicy.Resolve(ctx, user.OrganizationID)
	var link *schema.FeatureEntitlementLink
	err = u.deps.Uof.Transact(ctx, func(ctx context.Context) error {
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
		// An AI credit entitlement is offered, and so linked, as the
		// entitlement routes offer it.
		if err := u.deps.AIPolicy.RequireType(ctx, entitlement.Type); err != nil {
			return err
		}
		if entitlement.Combined {
			return apierrors.UnprocessableEntity(operation+".EntitlementIsCombined",
				"a combined entitlement is not granted, so a Feature cannot be linked to it: link its sources")
		}
		held, err := q.GetLiveEntitlementLinkOfFeature(ctx, db.GetLiveEntitlementLinkOfFeatureParams{
			OrganizationID: user.OrganizationID, FeatureID: locked.ID, EntitlementID: entitlement.ID,
		})
		if err == nil {
			link, err = catalogue.GetEntitlementLink(ctx, q, user.OrganizationID, held)
			return err
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}

		at, err := catalogue.Now(ctx, q)
		if err != nil {
			return err
		}
		linkID, err := q.InsertEntitlementLink(ctx, db.InsertEntitlementLinkParams{
			OrganizationID: user.OrganizationID, FeatureID: locked.ID, EntitlementID: entitlement.ID,
			At: catalogue.Timestamp(at), UserID: user.ID,
		})
		if catalogue.EntitlementGone(err) {
			return entitlementNotFound(entitlementSlug)
		}
		if err != nil {
			return err
		}
		recorded, err := catalogue.Record(ctx, q, user.OrganizationID, user.ID, locked.ID, at,
			catalogue.EntitlementLinkEntry(schema.LinkLinked, entitlement.Entitlement))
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
		err = catalogue.Announce(ctx, u.outbox, user.OrganizationID, events.FeatureLinkedEntitlementsChanged, schema.FeatureChanged{Feature: feature, Entry: recorded}, at)
		if err != nil {
			return err
		}
		link, err = catalogue.GetEntitlementLink(ctx, q, user.OrganizationID, linkID)
		return err
	})
	if err != nil {
		return nil, err
	}
	return link, nil
}

func entitlementNotFound(slug string) error {
	return apierrors.NotFoundf(operation+".EntitlementNotFound", "Entitlement %q not found", slug)
}
