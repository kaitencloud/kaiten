package updatefeature

import (
	"context"
	"fmt"
	"slices"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/outbox"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

const operation = "UpdateFeature"

type UseCase struct {
	deps   catalogue.Deps
	outbox *outbox.ScopedRepository
}

func NewUseCase(deps catalogue.Deps) *UseCase {
	return &UseCase{deps: deps, outbox: outbox.NewScopedRepository(deps.Uof)}
}

// Execute replaces the Feature's name, description, tags and target with
// the command's, under the Feature's lock: what the command omits is
// cleared. The slug cannot change, nor the stage, which only a change of
// stage moves; the command may omit the stage or repeat the stored one.
//
// One event per fact: a change of name, description or tags emits
// FEATURE_UPDATED with both sides; a change of target records a TARGET entry
// and emits FEATURE_TARGET_CHANGED; a command that changes both emits both,
// and one that changes nothing writes nothing.
func (u *UseCase) Execute(ctx context.Context, slug string, command *Command) (*schema.Feature, error) {
	user, err := u.deps.Caller(ctx)
	if err != nil {
		return nil, err
	}
	draft, err := catalogue.Prepare(*command, operation)
	if err != nil {
		return nil, err
	}
	var updated *schema.Feature
	err = u.deps.Uof.Transact(ctx, func(ctx context.Context) error {
		q := u.deps.Queries(ctx)
		locked, err := catalogue.Lock(ctx, q, user.OrganizationID, slug, operation)
		if err != nil {
			return err
		}
		if draft.Slug != locked.Slug {
			return apierrors.UnprocessableEntity(operation+".ImmutableSlug", "a Feature's slug is immutable")
		}
		if draft.Stage != "" && db.FeatureStage(draft.Stage) != locked.Stage {
			return apierrors.UnprocessableEntity(operation+".StageNotSettable",
				fmt.Sprintf("Feature %q is %s: its stage changes only through changeFeatureStage", slug, locked.Stage))
		}
		before, err := catalogue.Get(ctx, q, user.OrganizationID, slug, operation)
		if err != nil {
			return err
		}
		stored, err := catalogue.StoredTarget(locked)
		if err != nil {
			return err
		}
		detailsChanged := draft.Name != locked.Name || !sameText(draft.Description, locked.Description) || !slices.Equal(draft.Tags, locked.Tags)
		targetChanged := !catalogue.SameTarget(stored, draft.Target)
		if !detailsChanged && !targetChanged {
			updated = before
			return nil
		}

		at, err := catalogue.Now(ctx, q)
		if err != nil {
			return err
		}
		targetStage, targetUnit, targetStart := draft.Target.Columns()
		_, err = q.UpdateFeature(ctx, db.UpdateFeatureParams{
			Name:              draft.Name,
			Description:       draft.Description,
			Tags:              draft.Tags,
			TargetStage:       targetStage,
			TargetPeriodUnit:  targetUnit,
			TargetPeriodStart: targetStart,
			At:                catalogue.Timestamp(at),
			OrganizationID:    user.OrganizationID,
			UserID:            user.ID,
			ID:                locked.ID,
		})
		if err != nil {
			return catalogue.WriteError(err)
		}
		var entry *schema.FeatureHistoryEntry
		if targetChanged {
			entry, err = catalogue.Record(ctx, q, user.OrganizationID, user.ID, locked.ID, at, catalogue.TargetEntry(stored, draft.Target))
			if err != nil {
				return err
			}
		}
		updated, err = catalogue.Get(ctx, q, user.OrganizationID, slug, operation)
		if err != nil {
			return err
		}
		if detailsChanged {
			err = catalogue.Announce(ctx, u.outbox, user.OrganizationID, events.FeatureUpdated, schema.FeatureUpdated{Before: before, After: updated}, at)
			if err != nil {
				return err
			}
		}
		if targetChanged {
			return catalogue.Announce(ctx, u.outbox, user.OrganizationID, events.FeatureTargetChanged, schema.FeatureChanged{Feature: updated, Entry: entry}, at)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return updated, nil
}

// sameText reports whether two optional texts are the same, absent included.
func sameText(a, b *string) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}
