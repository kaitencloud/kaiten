package createfeature

import (
	"context"
	"fmt"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/outbox"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

const operation = "CreateFeature"

type UseCase struct {
	deps   catalogue.Deps
	outbox *outbox.ScopedRepository
}

func NewUseCase(deps catalogue.Deps) *UseCase {
	return &UseCase{deps: deps, outbox: outbox.NewScopedRepository(deps.Uof)}
}

// Execute declares a Feature at the stage the command names, PLANNED when it
// names none: any of the six is accepted, an existing capability being
// declared as it stands. Its history opens in the same transaction, with a
// STAGE entry from no stage to that one and, when the command sets a target,
// a TARGET entry from none; all three rows carry the one instant the write
// reads. Only FEATURE_CREATED is emitted: the entries are the creation's,
// not changes of their own.
func (u *UseCase) Execute(ctx context.Context, command *Command) (*schema.Feature, error) {
	user, err := u.deps.Caller(ctx)
	if err != nil {
		return nil, err
	}
	draft, err := catalogue.Prepare(*command, operation)
	if err != nil {
		return nil, err
	}
	stage := draft.Stage
	if stage == "" {
		stage = schema.Planned
	}
	var created *schema.Feature
	err = u.deps.Uof.Transact(ctx, func(ctx context.Context) error {
		q := u.deps.Queries(ctx)
		at, err := catalogue.Now(ctx, q)
		if err != nil {
			return err
		}
		targetStage, targetUnit, targetStart := draft.Target.Columns()
		id, err := q.CreateFeature(ctx, db.CreateFeatureParams{
			Slug:              draft.Slug,
			Name:              draft.Name,
			Description:       draft.Description,
			Stage:             db.FeatureStage(stage),
			At:                catalogue.Timestamp(at),
			TargetStage:       targetStage,
			TargetPeriodUnit:  targetUnit,
			TargetPeriodStart: targetStart,
			Tags:              draft.Tags,
			OrganizationID:    user.OrganizationID,
			UserID:            user.ID,
		})
		if apierrors.IsUniqueViolationOnConstraint(err, catalogue.SlugConstraint) {
			return apierrors.Conflict(operation+".SlugConflict", fmt.Sprintf("a Feature with slug %q already exists", draft.Slug))
		}
		if err != nil {
			return catalogue.WriteError(err)
		}
		if _, err := catalogue.Record(ctx, q, user.OrganizationID, user.ID, id, at, catalogue.StageEntry(nil, stage, nil, nil)); err != nil {
			return err
		}
		if draft.Target != nil {
			if _, err := catalogue.Record(ctx, q, user.OrganizationID, user.ID, id, at, catalogue.TargetEntry(nil, draft.Target)); err != nil {
				return err
			}
		}
		created, err = catalogue.Get(ctx, q, user.OrganizationID, draft.Slug, operation)
		if err != nil {
			return err
		}
		return catalogue.Announce(ctx, u.outbox, user.OrganizationID, events.FeatureCreated, created, at)
	})
	if err != nil {
		return nil, err
	}
	return created, nil
}
