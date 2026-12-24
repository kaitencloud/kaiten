package unlinkfeaturefromrelease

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

const operation = "UnlinkFeatureFromRelease"

type UseCase struct {
	deps   catalogue.Deps
	outbox *outbox.ScopedRepository
}

func NewUseCase(deps catalogue.Deps) *UseCase {
	return &UseCase{deps: deps, outbox: outbox.NewScopedRepository(deps.Uof)}
}

// Execute ends the live link of a Feature and a Release, under the Release's
// lock and then the Feature's: the order of every write that names a Release,
// because its deletion locks the Release first and the Features that name it
// after. The link keeps the Release's slug and version; its UNLINKED entry
// carries them, and FEATURE_CARRIED_CHANGED announces it, all dated by one
// instant.
func (u *UseCase) Execute(ctx context.Context, slug, releaseSlug string) error {
	user, err := u.deps.Caller(ctx)
	if err != nil {
		return err
	}
	return u.deps.Uof.Transact(ctx, func(ctx context.Context) error {
		q := u.deps.Queries(ctx)
		release, ok, err := catalogue.LockRelease(ctx, q, user.OrganizationID, releaseSlug)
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
			return releaseNotFound(releaseSlug)
		}
		held, err := q.GetLiveReleaseLinkOfFeature(ctx, db.GetLiveReleaseLinkOfFeatureParams{
			OrganizationID: user.OrganizationID, FeatureID: locked.ID, ReleaseID: release.ID,
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return apierrors.NotFoundf(operation+".NotLinked", "Release %q is not named for Feature %q", releaseSlug, slug)
		}
		if err != nil {
			return err
		}

		at, err := catalogue.Now(ctx, q)
		if err != nil {
			return err
		}
		_, err = q.EndReleaseLink(ctx, db.EndReleaseLinkParams{
			At: catalogue.Timestamp(at), ReleaseSlug: &release.Slug, ReleaseVersion: &release.Version,
			OrganizationID: user.OrganizationID, UserID: user.ID, ID: held,
		})
		if err != nil {
			return catalogue.WriteError(err)
		}
		entry, err := catalogue.Record(ctx, q, user.OrganizationID, user.ID, locked.ID, at,
			catalogue.CarriedEntry(schema.LinkUnlinked, release))
		if catalogue.ReleaseGone(err) {
			return releaseNotFound(releaseSlug)
		}
		if err != nil {
			return err
		}
		feature, err := catalogue.Get(ctx, q, user.OrganizationID, slug, operation)
		if err != nil {
			return err
		}
		return catalogue.Announce(ctx, u.outbox, user.OrganizationID, events.FeatureCarriedChanged, schema.FeatureChanged{Feature: feature, Entry: entry}, at)
	})
}

func releaseNotFound(slug string) error {
	return apierrors.NotFoundf(operation+".ReleaseNotFound", "Release %q not found", slug)
}
