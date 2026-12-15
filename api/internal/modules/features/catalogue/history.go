package catalogue

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	shared "github.com/kaitencloud/kaiten/api/internal/shared/user"
)

// releaseConstraint is feature_history's reference to the Release a STAGE
// entry names.
const releaseConstraint = "feature_history_release_id_fkey"

// Entry is one fact a write records in a Feature's history. Build it with
// StageEntry or TargetEntry.
type Entry struct {
	kind db.FeatureHistoryKind
	// STAGE: the stage left, nil at creation; the stage entered; the Release
	// the change came with and the note, when given.
	from, to *db.FeatureStage
	release  *Release
	note     *string
	// TARGET: the target before and after, nil for none.
	fromTarget, toTarget *Target
}

// StageEntry records a change of stage: from is nil on the entry that
// creates the Feature.
func StageEntry(from *schema.Stage, to schema.Stage, release *Release, note *string) Entry {
	entry := Entry{kind: db.FeatureHistoryKindSTAGE, release: release, note: note}
	if from != nil {
		left := db.FeatureStage(*from)
		entry.from = &left
	}
	entered := db.FeatureStage(to)
	entry.to = &entered
	return entry
}

// TargetEntry records a change of target: from nil is a target set, to nil a
// target removed, both a target moved.
func TargetEntry(from, to *Target) Entry {
	return Entry{kind: db.FeatureHistoryKindTARGET, fromTarget: from, toTarget: to}
}

// Record appends entry to a Feature's history, dated at, and answers it as
// the history reads it. The caller holds the Feature's lock, or creates the
// Feature in the same transaction. An actor who is no longer an active member
// is refused (CurrentUser.NotInOrganization); every other error is returned
// as it is, ReleaseGone's included.
func Record(ctx context.Context, q *db.Queries, organizationID, userID, featureID uuid.UUID, at time.Time, entry Entry) (*schema.FeatureHistoryEntry, error) {
	fromStage, fromUnit, fromStart := entry.fromTarget.Columns()
	toStage, toUnit, toStart := entry.toTarget.Columns()
	params := db.InsertFeatureHistoryParams{
		FeatureID:             featureID,
		Kind:                  entry.kind,
		FromStage:             entry.from,
		ToStage:               entry.to,
		ReleaseID:             nil,
		ReleaseSlug:           nil,
		ReleaseVersion:        nil,
		FromTargetStage:       fromStage,
		FromTargetPeriodUnit:  fromUnit,
		FromTargetPeriodStart: fromStart,
		ToTargetStage:         toStage,
		ToTargetPeriodUnit:    toUnit,
		ToTargetPeriodStart:   toStart,
		Note:                  entry.note,
		At:                    Timestamp(at),
		OrganizationID:        organizationID,
		UserID:                userID,
	}
	if entry.release != nil {
		params.ReleaseID = &entry.release.ID
		params.ReleaseSlug = &entry.release.Slug
		params.ReleaseVersion = &entry.release.Version
	}
	id, err := q.InsertFeatureHistory(ctx, params)
	if err != nil {
		return nil, WriteError(err)
	}
	row, err := q.GetFeatureHistoryEntry(ctx, db.GetFeatureHistoryEntryParams{OrganizationID: organizationID, ID: id})
	if err != nil {
		return nil, err
	}
	return ToEntry(row.FeatureHistory, row.CreatedByName)
}

// ToEntry presents a history row; by is its actor's name. The Release comes
// from the entry's own copy, which outlives the Release.
func ToEntry(row db.FeatureHistory, by string) (*schema.FeatureHistoryEntry, error) {
	entry := &schema.FeatureHistoryEntry{
		ID:         row.ID,
		Kind:       schema.HistoryKind(row.Kind),
		OccurredAt: row.CreatedAt.Time,
		By:         shared.User{ID: row.CreatedByID, Name: by},
		Note:       row.Note,
		Stage:      nil,
		Target:     nil,
	}
	switch row.Kind {
	case db.FeatureHistoryKindSTAGE:
		if row.ToStage == nil {
			return nil, fmt.Errorf("feature history: STAGE entry %s has no stage", row.ID)
		}
		move := &schema.FeatureStageMove{From: nil, To: schema.Stage(*row.ToStage), Release: nil}
		if row.FromStage != nil {
			from := schema.Stage(*row.FromStage)
			move.From = &from
		}
		if row.ReleaseSlug != nil && row.ReleaseVersion != nil {
			move.Release = &schema.FeatureRelease{ID: row.ReleaseID, Slug: *row.ReleaseSlug, Version: *row.ReleaseVersion}
		}
		entry.Stage = move
	case db.FeatureHistoryKindTARGET:
		from, err := targetOf(row.FromTargetStage, row.FromTargetPeriodUnit, row.FromTargetPeriodStart)
		if err != nil {
			return nil, err
		}
		to, err := targetOf(row.ToTargetStage, row.ToTargetPeriodUnit, row.ToTargetPeriodStart)
		if err != nil {
			return nil, err
		}
		move := &schema.FeatureTargetMove{From: nil, To: nil}
		if move.From, err = from.Schema(); err != nil {
			return nil, err
		}
		if move.To, err = to.Schema(); err != nil {
			return nil, err
		}
		entry.Target = move
	}
	return entry, nil
}

// Release is the Release a STAGE entry names, as the entry copies it.
type Release struct {
	ID      uuid.UUID
	Slug    string
	Version string
}

// FindRelease reads the Release of the organization a change of stage names;
// false when it has none by that slug.
func FindRelease(ctx context.Context, q *db.Queries, organizationID uuid.UUID, slug string) (Release, bool, error) {
	row, err := q.GetReleaseForStage(ctx, db.GetReleaseForStageParams{OrganizationID: organizationID, Slug: slug})
	if errors.Is(err, pgx.ErrNoRows) {
		return Release{}, false, nil
	}
	if err != nil {
		return Release{}, false, err
	}
	return Release{ID: row.ID, Slug: row.Slug, Version: row.Version}, true, nil
}

// ReleaseGone reports whether err is a STAGE entry refused because the
// Release it names was deleted after FindRelease read it: the same answer as
// a Release that was never there.
func ReleaseGone(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23503" && pgErr.ConstraintName == releaseConstraint
}
