package deletefeatureflag

import (
	"context"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/dogfooding"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/outbox"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/services"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/uow"
	"github.com/kaitencloud/kaiten/api/internal/modules/featureflags/events"
	"github.com/kaitencloud/kaiten/api/internal/platform/currentuser"
)

// LinkEnder is what a deletion asks of the Features module: to end the link a
// Feature has to the flag, in this transaction, before the flag goes. Declared
// here rather than imported, so that this module names no other module's
// storage.
type LinkEnder interface {
	FlagDeleted(ctx context.Context, flagID uuid.UUID) error
}

// Deps lists exactly what this handler needs, instead of the full
// services.Container.
type Deps struct {
	UserProvider  currentuser.Provider
	Uof           *uow.UnitOfWork
	UsageReporter services.UsageReporter
	Links         LinkEnder
}

type UseCase struct {
	deps   Deps
	repo   *CommandRepository
	outbox *outbox.ScopedRepository
}

func NewUseCase(deps Deps) *UseCase {
	return &UseCase{
		deps:   deps,
		repo:   NewCommandRepository(deps.Uof),
		outbox: outbox.NewScopedRepository(deps.Uof),
	}
}

func (h *UseCase) Execute(ctx context.Context, slug string) error {
	u, err := h.deps.UserProvider.GetUser(ctx)
	if err != nil {
		return err
	}

	err = h.deps.Uof.Transact(ctx, func(ctx context.Context) error {
		// The flag first, then the Feature linked to it: the order every
		// write of a link takes them in. A deletion refused below rolls the
		// ended link back with everything else.
		flagID, err := h.repo.LockFeatureFlag(ctx, slug, u.OrganizationID)
		if err != nil {
			return err
		}
		if err := h.deps.Links.FlagDeleted(ctx, flagID); err != nil {
			return err
		}
		deleteFeatureFlag, err := h.repo.DeleteFeatureFlag(ctx, slug, u.OrganizationID)
		if err != nil {
			return err
		}

		event := outbox.NewOutboxMessage(
			u.OrganizationID,
			events.FeatureFlagDeleted.Name,
			events.FeatureFlagDeleted.Type,
			deleteFeatureFlag,
			nil,
		)

		return h.outbox.CreateOutboxEvent(ctx, event)
	})
	if err != nil {
		return err
	}

	h.deps.UsageReporter.DecrementAsync(u.OrganizationID, dogfooding.FeatureFlagEntitlementSlug)

	return nil
}
