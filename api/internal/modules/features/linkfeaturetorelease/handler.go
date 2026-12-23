package linkfeaturetorelease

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

const operation = "LinkFeatureToRelease"

type UseCase struct {
	deps   catalogue.Deps
	outbox *outbox.ScopedRepository
}

func NewUseCase(deps catalogue.Deps) *UseCase {
	return &UseCase{deps: deps, outbox: outbox.NewScopedRepository(deps.Uof)}
}

// Execute names a Release as carrying a Feature, under the Release's lock and
// then the Feature's.
//
//   - No live link of the pair: it is made (LINKED).
//   - A live link of the pair: nothing is written and nothing is announced.
//
// A Release can be named for any number of Features, so another Feature's
// link to it is no obstacle, and nothing is written on the Release. What it
// writes is the link, its history entry and FEATURE_CARRIED_CHANGED, all dated
// by the one instant read after the locks.
//
// The Release is locked first, then the Feature: the order of every write that
// names a Release, because its deletion locks the Release first and the
// Features that name it after. A Release deleted first is one that was never
// there; one deleted after waits for this write. The foreign keys' refusal is
// answered the same way, as a safety net.
func (u *UseCase) Execute(ctx context.Context, slug, releaseSlug string) (*schema.FeatureReleaseLink, error) {
	user, err := u.deps.Caller(ctx)
	if err != nil {
		return nil, err
	}
	var link *schema.FeatureReleaseLink
	err = u.deps.Uof.Transact(ctx, func(ctx context.Context) error {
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
		if err == nil {
			link, err = catalogue.GetReleaseLink(ctx, q, user.OrganizationID, held)
			return err
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}

		at, err := catalogue.Now(ctx, q)
		if err != nil {
			return err
		}
		linkID, err := q.InsertReleaseLink(ctx, db.InsertReleaseLinkParams{
			OrganizationID: user.OrganizationID, FeatureID: locked.ID, ReleaseID: release.ID,
			At: catalogue.Timestamp(at), UserID: user.ID,
		})
		if catalogue.ReleaseGone(err) {
			return releaseNotFound(releaseSlug)
		}
		if err != nil {
			return err
		}
		recorded, err := catalogue.Record(ctx, q, user.OrganizationID, user.ID, locked.ID, at,
			catalogue.CarriedEntry(schema.LinkLinked, release))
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
		err = catalogue.Announce(ctx, u.outbox, user.OrganizationID, events.FeatureCarriedChanged, schema.FeatureChanged{Feature: feature, Entry: recorded}, at)
		if err != nil {
			return err
		}
		link, err = catalogue.GetReleaseLink(ctx, q, user.OrganizationID, linkID)
		return err
	})
	if err != nil {
		return nil, err
	}
	return link, nil
}

func releaseNotFound(slug string) error {
	return apierrors.NotFoundf(operation+".ReleaseNotFound", "Release %q not found", slug)
}
