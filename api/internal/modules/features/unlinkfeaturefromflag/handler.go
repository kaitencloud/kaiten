package unlinkfeaturefromflag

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

const operation = "UnlinkFeatureFromFlag"

type UseCase struct {
	deps   catalogue.Deps
	outbox *outbox.ScopedRepository
}

func NewUseCase(deps catalogue.Deps) *UseCase {
	return &UseCase{deps: deps, outbox: outbox.NewScopedRepository(deps.Uof)}
}

// Execute ends the live link of a Feature and a flag, under the flag's lock
// and then the Feature's: the flag's deletion takes them in that order too, and
// the other way round would deadlock with it. The link keeps the flag's slug and name as they are at the instant it
// ends; its UNLINKED entry carries them and the role the link had, and
// FEATURE_LINKED_FLAGS_CHANGED announces it, all dated by that instant.
func (u *UseCase) Execute(ctx context.Context, slug, flagSlug string) error {
	user, err := u.deps.Caller(ctx)
	if err != nil {
		return err
	}
	return u.deps.Uof.Transact(ctx, func(ctx context.Context) error {
		q := u.deps.Queries(ctx)
		flag, ok, err := catalogue.LockFlag(ctx, q, user.OrganizationID, flagSlug)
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
			return apierrors.NotFoundf(operation+".FlagNotFound", "Feature flag %q not found", flagSlug)
		}
		held, err := q.GetLiveFlagLinkOfFeature(ctx, db.GetLiveFlagLinkOfFeatureParams{OrganizationID: user.OrganizationID, FeatureID: locked.ID, FlagID: flag.ID})
		if errors.Is(err, pgx.ErrNoRows) {
			return apierrors.NotFoundf(operation+".NotLinked", "Feature %q is not linked to feature flag %q", slug, flagSlug)
		}
		if err != nil {
			return err
		}

		at, err := catalogue.Now(ctx, q)
		if err != nil {
			return err
		}
		_, err = q.EndFlagLink(ctx, db.EndFlagLinkParams{
			At: catalogue.Timestamp(at), FlagSlug: &flag.Slug, FlagName: &flag.Name,
			OrganizationID: user.OrganizationID, UserID: user.ID, ID: held.ID,
		})
		if err != nil {
			return catalogue.WriteError(err)
		}
		entry, err := catalogue.Record(ctx, q, user.OrganizationID, user.ID, locked.ID, at,
			catalogue.FlagLinkEntry(schema.LinkUnlinked, flag, catalogue.PresentRole(held.Role), nil))
		if catalogue.FlagGone(err) {
			return apierrors.NotFoundf(operation+".FlagNotFound", "Feature flag %q not found", flagSlug)
		}
		if err != nil {
			return err
		}
		feature, err := catalogue.Get(ctx, q, user.OrganizationID, slug, operation)
		if err != nil {
			return err
		}
		return catalogue.Announce(ctx, u.outbox, user.OrganizationID, events.FeatureLinkedFlagsChanged, schema.FeatureChanged{Feature: feature, Entry: entry}, at)
	})
}
