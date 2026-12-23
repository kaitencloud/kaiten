package catalogue

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	shared "github.com/kaitencloud/kaiten/api/internal/shared/user"
)

// Entry is one fact a write records in a Feature's history. Build it with
// StageEntry, TargetEntry, FlagLinkEntry, EntitlementLinkEntry or
// CarriedEntry.
type Entry struct {
	kind db.FeatureHistoryKind
	// STAGE: the stage left, nil at creation; the stage entered; the Release
	// the change came with and the note, when given. CARRIED uses release too:
	// the Release named as carrying the Feature, and what happened, in
	// linkAction.
	from, to *db.FeatureStage
	release  *Release
	note     *string
	// TARGET: the target before and after, nil for none.
	fromTarget, toTarget *Target
	// FLAG_LINK: what happened, the flag as it was called then, the role the
	// link has after the fact and, for a ROLE_CHANGED, the role before.
	linkAction     *db.FeatureLinkAction
	flag           *Flag
	role, fromRole *db.FeatureFlagRole
	// ENTITLEMENT_LINK: what happened, in linkAction, and the entitlement as
	// it was called then.
	entitlement *Entitlement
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

// FlagLinkEntry records a fact about the link of a flag: action is LINKED,
// UNLINKED, DELETED or ROLE_CHANGED, flag is the flag as it is called now,
// role is the link's role after the fact (the role it had, for an UNLINKED or
// a DELETED one) and fromRole the role before a ROLE_CHANGED. A nil role is
// no role.
func FlagLinkEntry(action schema.FeatureLinkAction, flag Flag, role, fromRole *schema.FeatureFlagRole) Entry {
	recorded := db.FeatureLinkAction(action)
	return Entry{kind: db.FeatureHistoryKindFLAGLINK, linkAction: &recorded, flag: &flag, role: RoleColumn(role), fromRole: RoleColumn(fromRole)}
}

// EntitlementLinkEntry records a fact about the link of an entitlement: action
// is LINKED, UNLINKED or DELETED, and entitlement is the entitlement as it is
// called now.
func EntitlementLinkEntry(action schema.FeatureLinkAction, entitlement Entitlement) Entry {
	recorded := db.FeatureLinkAction(action)
	return Entry{kind: db.FeatureHistoryKindENTITLEMENTLINK, linkAction: &recorded, entitlement: &entitlement}
}

// CarriedEntry records a fact about a Release named as carrying the Feature:
// action is LINKED, UNLINKED or DELETED, and release is the Release as the
// entry copies it.
func CarriedEntry(action schema.FeatureLinkAction, release Release) Entry {
	recorded := db.FeatureLinkAction(action)
	return Entry{kind: db.FeatureHistoryKindCARRIED, linkAction: &recorded, release: &release}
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
		LinkAction:            entry.linkAction,
		FlagID:                nil,
		FlagSlug:              nil,
		FlagName:              nil,
		FlagRole:              entry.role,
		FromFlagRole:          entry.fromRole,
		EntitlementID:         nil,
		EntitlementSlug:       nil,
		EntitlementName:       nil,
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
	if entry.flag != nil {
		params.FlagID = &entry.flag.ID
		params.FlagSlug = &entry.flag.Slug
		params.FlagName = &entry.flag.Name
	}
	if entry.entitlement != nil {
		params.EntitlementID = &entry.entitlement.ID
		params.EntitlementSlug = &entry.entitlement.Slug
		params.EntitlementName = &entry.entitlement.Name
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

// ToEntry presents a history row; by is its actor's name. The Release, the
// flag and the entitlement come from the entry's own copy, which outlives
// them.
func ToEntry(row db.FeatureHistory, by string) (*schema.FeatureHistoryEntry, error) {
	entry := &schema.FeatureHistoryEntry{
		ID:              row.ID,
		Kind:            schema.HistoryKind(row.Kind),
		OccurredAt:      row.CreatedAt.Time,
		By:              shared.User{ID: row.CreatedByID, Name: by},
		Note:            row.Note,
		Stage:           nil,
		Target:          nil,
		FlagLink:        nil,
		EntitlementLink: nil,
		Carried:         nil,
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
	case db.FeatureHistoryKindFLAGLINK:
		if row.LinkAction == nil || row.FlagSlug == nil || row.FlagName == nil {
			return nil, fmt.Errorf("feature history: FLAG_LINK entry %s has no action or no flag", row.ID)
		}
		entry.FlagLink = &schema.FeatureFlagLinkMove{
			Action:   schema.FeatureLinkAction(*row.LinkAction),
			Flag:     schema.FeatureHistoryFlag{ID: row.FlagID, Slug: *row.FlagSlug, Name: *row.FlagName},
			Role:     PresentRole(row.FlagRole),
			FromRole: nil,
		}
		if *row.LinkAction == db.FeatureLinkActionROLECHANGED {
			entry.FlagLink.FromRole = PresentRole(row.FromFlagRole)
		}
	case db.FeatureHistoryKindENTITLEMENTLINK:
		if row.LinkAction == nil || row.EntitlementSlug == nil || row.EntitlementName == nil {
			return nil, fmt.Errorf("feature history: ENTITLEMENT_LINK entry %s has no action or no entitlement", row.ID)
		}
		entry.EntitlementLink = &schema.FeatureEntitlementLinkMove{
			Action:      schema.FeatureLinkAction(*row.LinkAction),
			Entitlement: schema.FeatureHistoryEntitlement{ID: row.EntitlementID, Slug: *row.EntitlementSlug, Name: *row.EntitlementName},
		}
	case db.FeatureHistoryKindCARRIED:
		if row.LinkAction == nil || row.ReleaseSlug == nil || row.ReleaseVersion == nil {
			return nil, fmt.Errorf("feature history: CARRIED entry %s has no action or no Release", row.ID)
		}
		entry.Carried = &schema.FeatureCarriedMove{
			Action:  schema.FeatureLinkAction(*row.LinkAction),
			Release: &schema.FeatureRelease{ID: row.ReleaseID, Slug: *row.ReleaseSlug, Version: *row.ReleaseVersion},
		}
	}
	return entry, nil
}

// Flag is the flag a FLAG_LINK entry names, as it was called when the fact
// happened.
type Flag struct {
	ID   uuid.UUID
	Slug string
	Name string
}

// Entitlement is the entitlement an ENTITLEMENT_LINK entry names, as it was
// called when the fact happened.
type Entitlement struct {
	ID   uuid.UUID
	Slug string
	Name string
}

// Release is the Release a STAGE or a CARRIED entry names, as the entry copies
// it.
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

// LockRelease reads the Release of the organization a write names and holds
// its row with a KEY SHARE lock until the transaction ends, so the Release
// cannot be deleted under the write; false when it has none by that slug. A
// write calls it before it locks the Feature: the named object first and the
// Feature after, as for a flag (LockFlag) and an entitlement. A read must not
// call it.
func LockRelease(ctx context.Context, q *db.Queries, organizationID uuid.UUID, slug string) (Release, bool, error) {
	row, err := q.LockReleaseForLink(ctx, db.LockReleaseForLinkParams{OrganizationID: organizationID, Slug: slug})
	if errors.Is(err, pgx.ErrNoRows) {
		return Release{}, false, nil
	}
	if err != nil {
		return Release{}, false, err
	}
	return Release{ID: row.ID, Slug: row.Slug, Version: row.Version}, true, nil
}

// releaseConstraints are the keys that refuse a link or an entry naming a
// Release the organization no longer has: the link's and the history's.
var releaseConstraints = []string{"feature_release_link_release_id_fkey", "feature_history_release_id_fkey"}

// ReleaseGone reports whether err is a link, or an entry, refused because the
// Release it names is gone: the same answer as a Release that was never there.
// A change of stage reads the Release with FindRelease, which locks nothing,
// so it can meet this. A link and an unlink hold the Release since
// LockRelease, so for them it is a safety net.
func ReleaseGone(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23503" && slices.Contains(releaseConstraints, pgErr.ConstraintName)
}

// flagConstraints are the keys that refuse a link or an entry naming a flag
// the organization no longer has: the link's and the history's.
var flagConstraints = []string{"feature_flag_link_flag_id_fkey", "feature_history_flag_id_fkey"}

// FlagGone reports whether err is a link, or the entry recording it, refused
// because the flag it names is gone. Every write that names a flag holds its
// row since LockFlag, so this is a safety net: the flag's deletion waits for
// them. It answers the same as a flag that was never there.
func FlagGone(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23503" && slices.Contains(flagConstraints, pgErr.ConstraintName)
}

// LockFlag reads the flag of the organization a link names and holds its row
// with a KEY SHARE lock until the transaction ends; false when it has none by
// that slug. Every write that names a flag calls it before it locks the
// Feature, because the flag's deletion locks the flag first and the Features
// linked to it after: taking them in the opposite order would deadlock the
// two, and PostgreSQL would abort one with 40P01. A read must not call it.
func LockFlag(ctx context.Context, q *db.Queries, organizationID uuid.UUID, slug string) (Flag, bool, error) {
	row, err := q.LockFlagForLink(ctx, db.LockFlagForLinkParams{OrganizationID: organizationID, Slug: slug})
	if errors.Is(err, pgx.ErrNoRows) {
		return Flag{}, false, nil
	}
	if err != nil {
		return Flag{}, false, err
	}
	return Flag{ID: row.ID, Slug: row.Slug, Name: row.Name}, true, nil
}

// entitlementConstraints are the keys that refuse a link or an entry naming an
// entitlement the organization no longer has: the link's and the history's.
var entitlementConstraints = []string{"feature_entitlement_link_entitlement_id_fkey", "feature_history_entitlement_id_fkey"}

// EntitlementGone reports whether err is a link, or the entry recording it,
// refused because the entitlement it names is gone. Every write that names an
// entitlement holds its row since LockEntitlement, so this is a safety net:
// the entitlement's deletion waits for them. It answers the same as an
// entitlement that was never there.
func EntitlementGone(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23503" && slices.Contains(entitlementConstraints, pgErr.ConstraintName)
}

// LockedEntitlement is an entitlement a link write holds, with what the rules
// of a link read of it.
type LockedEntitlement struct {
	Entitlement
	// Type is the entitlement's type, as the entitlements module names it.
	Type string
	// Combined says it sums other entitlements' usage: nothing grants it, so
	// nothing can be linked to it.
	Combined bool
}

// LockEntitlement reads the entitlement of the organization a link names and
// holds its row with a KEY SHARE lock until the transaction ends; false when
// it has none by that slug. Every write that names an entitlement calls it
// before it locks the Feature, because the entitlement's deletion locks the
// entitlement first and the Features linked to it after: taking them in the
// opposite order would deadlock the two, and PostgreSQL would abort one with
// 40P01. A read must not call it.
func LockEntitlement(ctx context.Context, q *db.Queries, organizationID uuid.UUID, slug string) (LockedEntitlement, bool, error) {
	row, err := q.LockEntitlementForLink(ctx, db.LockEntitlementForLinkParams{OrganizationID: organizationID, Slug: slug})
	if errors.Is(err, pgx.ErrNoRows) {
		return LockedEntitlement{}, false, nil
	}
	if err != nil {
		return LockedEntitlement{}, false, err
	}
	return LockedEntitlement{Entitlement: Entitlement{ID: row.ID, Slug: row.Slug, Name: row.Name}, Type: row.Type, Combined: row.Combined}, true, nil
}
