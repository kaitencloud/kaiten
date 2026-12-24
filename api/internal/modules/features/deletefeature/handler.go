package deletefeature

import (
	"context"
	"fmt"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/outbox"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

const operation = "DeleteFeature"

type UseCase struct {
	deps   catalogue.Deps
	outbox *outbox.ScopedRepository
}

func NewUseCase(deps catalogue.Deps) *UseCase {
	return &UseCase{deps: deps, outbox: outbox.NewScopedRepository(deps.Uof)}
}

// Execute deletes a Feature that never left PLANNED, with its history, its
// links and the record of the Releases named for it, and frees its slug. The
// Releases themselves stay. One that left PLANNED, even to come back, is
// history and stays: archiving retires it.
//
// The decision is made under the Feature's row lock, from its history read
// after the lock was granted. A change of stage takes the same lock before it
// writes its entry, so it either committed first, and the history shows it,
// or waits for the delete and then finds no Feature.
func (u *UseCase) Execute(ctx context.Context, slug string) error {
	user, err := u.deps.Caller(ctx)
	if err != nil {
		return err
	}
	return u.deps.Uof.Transact(ctx, func(ctx context.Context) error {
		q := u.deps.Queries(ctx)
		locked, err := catalogue.LockForDelete(ctx, q, user.OrganizationID, slug, operation)
		if err != nil {
			return err
		}
		// The event carries the Feature as it was.
		gone, err := catalogue.Get(ctx, q, user.OrganizationID, slug, operation)
		if err != nil {
			return err
		}
		if !gone.Deletable {
			return apierrors.Conflict(operation+".LeftPlanned", fmt.Sprintf(
				"Feature %q has left PLANNED: it is history and cannot be deleted; archive it instead by changing its stage to ARCHIVED", slug))
		}
		at, err := catalogue.Now(ctx, q)
		if err != nil {
			return err
		}
		if err := q.DeleteFeature(ctx, db.DeleteFeatureParams{OrganizationID: user.OrganizationID, ID: locked.ID}); err != nil {
			return err
		}
		return catalogue.Announce(ctx, u.outbox, user.OrganizationID, events.FeatureDeleted, gone, at)
	})
}
