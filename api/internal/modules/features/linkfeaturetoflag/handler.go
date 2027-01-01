package linkfeaturetoflag

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/outbox"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

const operation = "LinkFeatureToFlag"

type UseCase struct {
	deps   catalogue.Deps
	outbox *outbox.ScopedRepository
}

func NewUseCase(deps catalogue.Deps) *UseCase {
	return &UseCase{deps: deps, outbox: outbox.NewScopedRepository(deps.Uof)}
}

// Execute sets the link of a Feature and a flag, under the flag's lock and then
// the Feature's. A command without a role is a link without one.
//
//   - No live link of the flag: it is made (LINKED).
//   - A live link of this pair with the same role: nothing is written and
//     nothing is announced.
//   - A live link of this pair with another role: the role changes
//     (ROLE_CHANGED, which carries the role before).
//   - A live link of the flag to another Feature: refused, naming it.
//
// What it writes is the link, its history entry and
// FEATURE_LINKED_FLAGS_CHANGED, all dated by the one instant read after the
// lock.
//
// The flag is locked first, then the Feature: the flag's deletion takes the
// flag's row and then the Features linked to it, and a write taking them the
// other way round would deadlock with it. A flag deleted first is a flag that
// was never there; one deleted after waits for this write. The foreign keys'
// refusal is answered the same way, as a safety net.
func (u *UseCase) Execute(ctx context.Context, slug, flagSlug string, command *Command) (*schema.FeatureFlagLink, error) {
	user, err := u.deps.Caller(ctx)
	if err != nil {
		return nil, err
	}
	var role *schema.FeatureFlagRole
	if command != nil {
		role = command.Role
	}
	// The schema refuses an unknown role first; this holds every other caller
	// to it.
	if role != nil && !role.Valid() {
		return nil, apierrors.UnprocessableEntity(operation+".InvalidRole", "the role is one of GATING, ROLLOUT, AB_TEST and KILL_SWITCH")
	}
	var link *schema.FeatureFlagLink
	err = u.deps.Uof.Transact(ctx, func(ctx context.Context) error {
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
			return flagNotFound(flagSlug)
		}
		held, err := q.GetLiveFlagLink(ctx, db.GetLiveFlagLinkParams{OrganizationID: user.OrganizationID, FlagID: flag.ID})
		live := err == nil
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if live && held.FeatureID != locked.ID {
			return linkedElsewhere(flag.Slug, held.FeatureSlug)
		}
		before := catalogue.PresentRole(held.Role)
		if live && catalogue.SameRole(before, role) {
			link, err = catalogue.GetFlagLink(ctx, q, user.OrganizationID, held.ID)
			return err
		}

		at, err := catalogue.Now(ctx, q)
		if err != nil {
			return err
		}
		linkID, entry := held.ID, catalogue.FlagLinkEntry(schema.LinkRoleChanged, flag, role, before)
		if live {
			err = q.SetFlagLinkRole(ctx, db.SetFlagLinkRoleParams{Role: catalogue.RoleColumn(role), OrganizationID: user.OrganizationID, ID: linkID})
		} else {
			entry = catalogue.FlagLinkEntry(schema.LinkLinked, flag, role, nil)
			linkID, err = q.InsertFlagLink(ctx, db.InsertFlagLinkParams{
				OrganizationID: user.OrganizationID, FeatureID: locked.ID, FlagID: flag.ID, Role: catalogue.RoleColumn(role),
				At: catalogue.Timestamp(at), UserID: user.ID,
			})
			if errors.Is(err, pgx.ErrNoRows) {
				// Another Feature's write took the flag since it was read.
				return takenSince(ctx, q, user.OrganizationID, flag)
			}
		}
		if catalogue.FlagGone(err) {
			return flagNotFound(flagSlug)
		}
		if err != nil {
			return err
		}
		recorded, err := catalogue.Record(ctx, q, user.OrganizationID, user.ID, locked.ID, at, entry)
		if catalogue.FlagGone(err) {
			return flagNotFound(flagSlug)
		}
		if err != nil {
			return err
		}
		feature, err := catalogue.Get(ctx, q, user.OrganizationID, slug, operation)
		if err != nil {
			return err
		}
		err = catalogue.Announce(ctx, u.outbox, user.OrganizationID, events.FeatureLinkedFlagsChanged, schema.FeatureChanged{Feature: feature, Entry: recorded}, at)
		if err != nil {
			return err
		}
		link, err = catalogue.GetFlagLink(ctx, q, user.OrganizationID, linkID)
		return err
	})
	if err != nil {
		return nil, err
	}
	return link, nil
}

// takenSince answers an insert that found the flag taken: the partial unique
// index let another Feature's link win. It names that Feature, which is read
// now, in the same transaction.
func takenSince(ctx context.Context, q *db.Queries, organizationID uuid.UUID, flag catalogue.Flag) error {
	held, err := q.GetLiveFlagLink(ctx, db.GetLiveFlagLinkParams{OrganizationID: organizationID, FlagID: flag.ID})
	if err != nil {
		return fmt.Errorf("feature flag %s refused a link and has none: %w", flag.Slug, err)
	}
	return linkedElsewhere(flag.Slug, held.FeatureSlug)
}

func linkedElsewhere(flagSlug, featureSlug string) error {
	return apierrors.Conflict(operation+".FlagLinkedElsewhere", fmt.Sprintf("Feature flag %q is already linked to Feature %q", flagSlug, featureSlug))
}

func flagNotFound(slug string) error {
	return apierrors.NotFoundf(operation+".FlagNotFound", "Feature flag %q not found", slug)
}
