package changefeaturestage

import (
	"context"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/outbox"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

const (
	operation     = "ChangeFeatureStage"
	maxNoteLength = 500
)

type UseCase struct {
	deps   catalogue.Deps
	outbox *outbox.ScopedRepository
}

func NewUseCase(deps catalogue.Deps) *UseCase {
	return &UseCase{deps: deps, outbox: outbox.NewScopedRepository(deps.Uof)}
}

// Execute moves a Feature to another stage, under its lock. Any stage but
// the current one is accepted: no move is refused for a business reason,
// and the target is never cleared by one.
//
// A move that names a Release locks the Release before the Feature, the order
// of every write that names one, because the Release's deletion locks it first
// and the Features that name it after.
//
// The move is one STAGE entry, carrying the Release it came with, as a copy
// that outlives the Release, and the note. stage_since takes the entry's
// instant, and FEATURE_STAGE_CHANGED carries the Feature after and the
// entry. The warnings are worked out before anything is written, answered
// with the Feature, and recorded nowhere. zonesReadable says whether the
// caller may read deployment zones, which the facade knows from its scopes: a
// warning names zones only then. It is no part of the command, which is the
// body the caller sends.
func (u *UseCase) Execute(ctx context.Context, slug string, command *Command, zonesReadable bool) (*schema.FeatureStageChangeResult, error) {
	user, err := u.deps.Caller(ctx)
	if err != nil {
		return nil, err
	}
	// The schema refuses both first, but for a note that is not Storable;
	// these hold every other caller to it.
	if !command.Stage.Valid() {
		return nil, apierrors.UnprocessableEntity(operation+".InvalidStage", "the stage is one of PLANNED, ALPHA, BETA, GA, DEPRECATED and ARCHIVED")
	}
	if note := command.Note; note != nil && (strings.TrimSpace(*note) == "" || utf8.RuneCountInString(*note) > maxNoteLength || !catalogue.Storable(*note)) {
		return nil, apierrors.UnprocessableEntity(operation+".InvalidNote", "a note is 1 to 500 characters of valid UTF-8, not blank, without a NUL character")
	}
	var result *schema.FeatureStageChangeResult
	err = u.deps.Uof.Transact(ctx, func(ctx context.Context) error {
		q := u.deps.Queries(ctx)
		var release *catalogue.Release
		if command.ReleaseSlug != nil {
			found, ok, err := catalogue.LockRelease(ctx, q, user.OrganizationID, *command.ReleaseSlug)
			if err != nil {
				return err
			}
			if ok {
				release = &found
			}
		}
		locked, err := catalogue.Lock(ctx, q, user.OrganizationID, slug, operation)
		if err != nil {
			return err
		}
		from := schema.Stage(locked.Stage)
		if from == command.Stage {
			return apierrors.Conflict(operation+".AlreadyInStage", fmt.Sprintf("Feature %q is already %s", slug, from))
		}
		// Checked after the Feature's lock and its stage, so that an unknown
		// Feature, then a stage it is at already, are the answers before an
		// unknown Release.
		if command.ReleaseSlug != nil && release == nil {
			return releaseNotFound(*command.ReleaseSlug)
		}
		facts := catalogue.StageFacts{NamesRelease: release != nil, ZonesReadable: zonesReadable}
		if command.Stage == schema.GA && release == nil {
			facts.NamedBefore, err = q.FeatureNamedRelease(ctx, db.FeatureNamedReleaseParams{OrganizationID: user.OrganizationID, FeatureID: locked.ID})
			if err != nil {
				return err
			}
			facts.CarriedNow, err = q.FeatureHasLiveReleaseLink(ctx, db.FeatureHasLiveReleaseLinkParams{OrganizationID: user.OrganizationID, FeatureID: locked.ID})
			if err != nil {
				return err
			}
		}
		// Only a move to ARCHIVED asks how many Instances are still granted
		// what the Feature is linked to, and which zones run a Release named
		// as carrying it: no other move runs either read.
		if command.Stage == schema.Archived {
			facts.GrantedInstances, err = u.countGranted(ctx, q, user.OrganizationID, locked.ID)
			if err != nil {
				return err
			}
			facts.CarryingZones, err = u.carryingZones(ctx, q, user.OrganizationID, locked.ID)
			if err != nil {
				return err
			}
		}
		warnings := catalogue.StageWarnings(command.Stage, facts)

		at, err := catalogue.Now(ctx, q)
		if err != nil {
			return err
		}
		_, err = q.SetFeatureStage(ctx, db.SetFeatureStageParams{
			Stage:          db.FeatureStage(command.Stage),
			At:             catalogue.Timestamp(at),
			OrganizationID: user.OrganizationID,
			UserID:         user.ID,
			ID:             locked.ID,
		})
		if err != nil {
			return catalogue.WriteError(err)
		}
		entry, err := catalogue.Record(ctx, q, user.OrganizationID, user.ID, locked.ID, at, catalogue.StageEntry(&from, command.Stage, release, command.Note))
		if release != nil && catalogue.ReleaseGone(err) {
			return releaseNotFound(release.Slug)
		}
		if err != nil {
			return err
		}
		feature, err := catalogue.Get(ctx, q, user.OrganizationID, slug, operation)
		if err != nil {
			return err
		}
		err = catalogue.Announce(ctx, u.outbox, user.OrganizationID, events.FeatureStageChanged, schema.FeatureChanged{Feature: feature, Entry: entry}, at)
		if err != nil {
			return err
		}
		result = &schema.FeatureStageChangeResult{Feature: feature, Warnings: warnings}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

// countGranted is how many Instances are granted at least one entitlement the
// Feature is live-linked to, as the module defines granted.
func (u *UseCase) countGranted(ctx context.Context, q *db.Queries, organizationID, featureID uuid.UUID) (int, error) {
	count, err := q.CountInstancesGrantedLinkedEntitlements(ctx, db.CountInstancesGrantedLinkedEntitlementsParams{
		OrganizationID: organizationID, FeatureID: featureID,
	})
	return int(count), err
}

// carryingZones are the organization's deployment zones whose current Release
// is named as carrying the Feature, by name.
func (u *UseCase) carryingZones(ctx context.Context, q *db.Queries, organizationID, featureID uuid.UUID) ([]schema.FeatureWarningZone, error) {
	rows, err := q.ListCarryingZones(ctx, db.ListCarryingZonesParams{OrganizationID: organizationID, FeatureID: featureID})
	if err != nil {
		return nil, err
	}
	zones := make([]schema.FeatureWarningZone, 0, len(rows))
	for _, row := range rows {
		zones = append(zones, schema.FeatureWarningZone{Slug: row.Slug, Name: row.Name})
	}
	return zones, nil
}

// releaseNotFound answers a Release the organization does not have, or no
// longer has.
func releaseNotFound(slug string) error {
	return apierrors.NotFoundf(operation+".ReleaseNotFound", "Release %q not found", slug)
}
