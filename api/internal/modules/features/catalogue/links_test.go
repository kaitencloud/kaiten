package catalogue

import (
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	shared "github.com/kaitencloud/kaiten/api/internal/shared/user"
)

func instant(minute int) pgtype.Timestamp {
	return pgtype.Timestamp{Time: time.Date(2026, time.December, 21, 10, minute, 0, 0, time.UTC), InfinityModifier: pgtype.Finite, Valid: true}
}

func str(s string) *string { return &s }

// FlagGone reads the refusals that mean the flag a link or an entry names was
// deleted under it: a foreign key violation on the link's reference to it or on
// the entry's, and nothing else.
func TestFlagGoneReadsTheTwoFlagForeignKeysAlone(t *testing.T) {
	for _, constraint := range []string{"feature_flag_link_flag_id_fkey", "feature_history_flag_id_fkey"} {
		gone := &pgconn.PgError{Code: "23503", ConstraintName: constraint}
		require.True(t, FlagGone(gone), constraint)
		require.True(t, FlagGone(fmt.Errorf("record entry: %w", gone)), "%s, wrapped", constraint)
		require.False(t, FlagGone(&pgconn.PgError{Code: "23514", ConstraintName: constraint}), "%s, not a foreign key violation", constraint)
	}

	require.False(t, FlagGone(&pgconn.PgError{Code: "23503", ConstraintName: "feature_history_feature_id_fkey"}), "the Feature's key")
	require.False(t, FlagGone(&pgconn.PgError{Code: "23503", ConstraintName: "feature_entitlement_link_entitlement_id_fkey"}), "the entitlement's key")
	require.False(t, FlagGone(&pgconn.PgError{Code: "23503", ConstraintName: "feature_history_release_id_fkey"}), "the Release's key")
	require.False(t, FlagGone(errors.New("connection reset by peer")))
	require.False(t, FlagGone(nil))
}

func TestEntitlementGoneReadsTheTwoEntitlementForeignKeysAlone(t *testing.T) {
	for _, constraint := range []string{"feature_entitlement_link_entitlement_id_fkey", "feature_history_entitlement_id_fkey"} {
		gone := &pgconn.PgError{Code: "23503", ConstraintName: constraint}
		require.True(t, EntitlementGone(gone), constraint)
		require.True(t, EntitlementGone(fmt.Errorf("record entry: %w", gone)), "%s, wrapped", constraint)
		require.False(t, EntitlementGone(&pgconn.PgError{Code: "23514", ConstraintName: constraint}), "%s, not a foreign key violation", constraint)
	}

	require.False(t, EntitlementGone(&pgconn.PgError{Code: "23503", ConstraintName: "feature_history_feature_id_fkey"}), "the Feature's key")
	require.False(t, EntitlementGone(&pgconn.PgError{Code: "23503", ConstraintName: "feature_flag_link_flag_id_fkey"}), "the flag's key")
	require.False(t, EntitlementGone(&pgconn.PgError{Code: "23503", ConstraintName: "feature_history_release_id_fkey"}), "the Release's key")
	require.False(t, EntitlementGone(errors.New("connection reset by peer")))
	require.False(t, EntitlementGone(nil))
}

func liveFlagLinkRow() db.GetFlagLinkRow {
	flagID, gating := uuid.New(), db.FeatureFlagRoleGATING
	return db.GetFlagLinkRow{
		ID: uuid.New(), FlagID: &flagID, Role: &gating,
		LinkedAt: instant(1), LinkedByID: uuid.New(), LinkedByName: "Ada",
		LiveSlug: str("dashboard-2"), LiveName: str("Dashboard 2"), LiveType: str("boolean"),
	}
}

// A live link shows its flag as the flag is now, so a renamed flag stays
// linked under its new names.
func TestALiveFlagLinkShowsTheFlagAsItIsNow(t *testing.T) {
	row := liveFlagLinkRow()
	row.CopiedSlug, row.CopiedName = str("a-copy-that-a-live-link-does-not-have"), str("Not shown")

	link, err := ToFlagLink(row)
	require.NoError(t, err)
	gating := schema.RoleGating
	require.Equal(t, &schema.FeatureFlagLink{
		ID:       row.ID,
		Flag:     schema.FeatureLinkedFlag{ID: row.FlagID, Slug: "dashboard-2", Name: "Dashboard 2", Type: str("boolean")},
		Role:     &gating,
		LinkedAt: row.LinkedAt.Time,
		LinkedBy: shared.User{ID: row.LinkedByID, Name: "Ada"},
	}, link)
}

func TestALiveFlagLinkWhoseFlagIsGoneIsReported(t *testing.T) {
	row := liveFlagLinkRow()
	row.FlagID, row.LiveSlug, row.LiveName, row.LiveType = nil, nil, nil, nil
	_, err := ToFlagLink(row)
	require.Error(t, err)
}

// An ended link shows the copy it kept, and no type: the flag may be gone, or
// no longer the one the link was made with.
func TestAnEndedFlagLinkShowsItsCopyAndNoType(t *testing.T) {
	row := liveFlagLinkRow()
	endedBy := uuid.New()
	unlinked := db.FeatureLinkActionUNLINKED
	row.EndedAt, row.EndedByID, row.EndedByName, row.EndedAs = instant(2), &endedBy, str("Grace"), &unlinked
	row.CopiedSlug, row.CopiedName = str("dashboard"), str("Dashboard")

	link, err := ToFlagLink(row)
	require.NoError(t, err)
	require.Equal(t, schema.FeatureLinkedFlag{ID: row.FlagID, Slug: "dashboard", Name: "Dashboard", Type: nil}, link.Flag,
		"the copy, not what the flag is called now")
	require.Equal(t, row.EndedAt.Time, *link.EndedAt)
	require.Equal(t, shared.User{ID: endedBy, Name: "Grace"}, *link.EndedBy)
	require.Equal(t, schema.LinkUnlinked, *link.EndedAs)
}

func TestAnEndedFlagLinkOutlivesItsFlag(t *testing.T) {
	row := liveFlagLinkRow()
	endedBy := uuid.New()
	deleted := db.FeatureLinkActionDELETED
	row.FlagID, row.LiveSlug, row.LiveName, row.LiveType = nil, nil, nil, nil
	row.EndedAt, row.EndedByID, row.EndedByName, row.EndedAs = instant(2), &endedBy, str("Grace"), &deleted
	row.CopiedSlug, row.CopiedName = str("dashboard"), str("Dashboard")

	link, err := ToFlagLink(row)
	require.NoError(t, err)
	require.Equal(t, schema.FeatureLinkedFlag{ID: nil, Slug: "dashboard", Name: "Dashboard", Type: nil}, link.Flag)
	require.Equal(t, schema.LinkDeleted, *link.EndedAs)
	require.Equal(t, schema.RoleGating, *link.Role, "the role the link had")
}

// A link the database's CHECK should have refused, ended without its copy, its
// author or its kind, is reported rather than shown half.
func TestAnEndedFlagLinkWithoutItsCopyItsAuthorOrItsKindIsReported(t *testing.T) {
	complete := func() db.GetFlagLinkRow {
		row := liveFlagLinkRow()
		endedBy, unlinked := uuid.New(), db.FeatureLinkActionUNLINKED
		row.EndedAt, row.EndedByID, row.EndedByName, row.EndedAs = instant(2), &endedBy, str("Grace"), &unlinked
		row.CopiedSlug, row.CopiedName = str("dashboard"), str("Dashboard")
		return row
	}
	_, err := ToFlagLink(complete())
	require.NoError(t, err)

	for name, damage := range map[string]func(*db.GetFlagLinkRow){
		"no slug":               func(r *db.GetFlagLinkRow) { r.CopiedSlug = nil },
		"no name":               func(r *db.GetFlagLinkRow) { r.CopiedName = nil },
		"no author":             func(r *db.GetFlagLinkRow) { r.EndedByID = nil },
		"no name of its author": func(r *db.GetFlagLinkRow) { r.EndedByName = nil },
		"no kind":               func(r *db.GetFlagLinkRow) { r.EndedAs = nil },
	} {
		row := complete()
		damage(&row)
		_, err := ToFlagLink(row)
		require.Error(t, err, name)
	}
}

func liveEntitlementLinkRow() db.GetEntitlementLinkRow {
	entitlementID, number := uuid.New(), db.EntitlementTypeNUMBER
	return db.GetEntitlementLinkRow{
		ID: uuid.New(), EntitlementID: &entitlementID,
		LinkedAt: instant(1), LinkedByID: uuid.New(), LinkedByName: "Ada",
		LiveSlug: str("seats"), LiveName: str("Team seats"), LiveType: &number,
	}
}

func TestALiveEntitlementLinkShowsTheEntitlementAsItIsNow(t *testing.T) {
	row := liveEntitlementLinkRow()

	link, err := ToEntitlementLink(row)
	require.NoError(t, err)
	require.Equal(t, &schema.FeatureEntitlementLink{
		ID:          row.ID,
		Entitlement: schema.FeatureLinkedEntitlement{ID: row.EntitlementID, Slug: "seats", Name: "Team seats", Type: str("NUMBER")},
		LinkedAt:    row.LinkedAt.Time,
		LinkedBy:    shared.User{ID: row.LinkedByID, Name: "Ada"},
	}, link)
}

func TestALiveEntitlementLinkWhoseEntitlementIsGoneIsReported(t *testing.T) {
	row := liveEntitlementLinkRow()
	row.EntitlementID, row.LiveSlug, row.LiveName, row.LiveType = nil, nil, nil, nil
	_, err := ToEntitlementLink(row)
	require.Error(t, err)
}

func TestAnEndedEntitlementLinkShowsItsCopyAndNoType(t *testing.T) {
	row := liveEntitlementLinkRow()
	endedBy := uuid.New()
	unlinked := db.FeatureLinkActionUNLINKED
	row.EndedAt, row.EndedByID, row.EndedByName, row.EndedAs = instant(2), &endedBy, str("Grace"), &unlinked
	row.CopiedSlug, row.CopiedName = str("seats"), str("Seats")

	link, err := ToEntitlementLink(row)
	require.NoError(t, err)
	require.Equal(t, schema.FeatureLinkedEntitlement{ID: row.EntitlementID, Slug: "seats", Name: "Seats", Type: nil}, link.Entitlement,
		"the copy, not what the entitlement is called now")
	require.Equal(t, row.EndedAt.Time, *link.EndedAt)
	require.Equal(t, shared.User{ID: endedBy, Name: "Grace"}, *link.EndedBy)
	require.Equal(t, schema.LinkUnlinked, *link.EndedAs)
}

func TestAnEndedEntitlementLinkOutlivesItsEntitlement(t *testing.T) {
	row := liveEntitlementLinkRow()
	endedBy := uuid.New()
	deleted := db.FeatureLinkActionDELETED
	row.EntitlementID, row.LiveSlug, row.LiveName, row.LiveType = nil, nil, nil, nil
	row.EndedAt, row.EndedByID, row.EndedByName, row.EndedAs = instant(2), &endedBy, str("Grace"), &deleted
	row.CopiedSlug, row.CopiedName = str("seats"), str("Seats")

	link, err := ToEntitlementLink(row)
	require.NoError(t, err)
	require.Equal(t, schema.FeatureLinkedEntitlement{ID: nil, Slug: "seats", Name: "Seats", Type: nil}, link.Entitlement)
	require.Equal(t, schema.LinkDeleted, *link.EndedAs)
}

func TestAnEndedEntitlementLinkWithoutItsCopyItsAuthorOrItsKindIsReported(t *testing.T) {
	complete := func() db.GetEntitlementLinkRow {
		row := liveEntitlementLinkRow()
		endedBy, unlinked := uuid.New(), db.FeatureLinkActionUNLINKED
		row.EndedAt, row.EndedByID, row.EndedByName, row.EndedAs = instant(2), &endedBy, str("Grace"), &unlinked
		row.CopiedSlug, row.CopiedName = str("seats"), str("Seats")
		return row
	}
	_, err := ToEntitlementLink(complete())
	require.NoError(t, err)

	for name, damage := range map[string]func(*db.GetEntitlementLinkRow){
		"no slug":               func(r *db.GetEntitlementLinkRow) { r.CopiedSlug = nil },
		"no name":               func(r *db.GetEntitlementLinkRow) { r.CopiedName = nil },
		"no author":             func(r *db.GetEntitlementLinkRow) { r.EndedByID = nil },
		"no name of its author": func(r *db.GetEntitlementLinkRow) { r.EndedByName = nil },
		"no kind":               func(r *db.GetEntitlementLinkRow) { r.EndedAs = nil },
	} {
		row := complete()
		damage(&row)
		_, err := ToEntitlementLink(row)
		require.Error(t, err, name)
	}
}

func liveReleaseLinkRow() db.GetReleaseLinkRow {
	releaseID := uuid.New()
	return db.GetReleaseLinkRow{
		ID: uuid.New(), ReleaseID: &releaseID,
		LinkedAt: instant(1), LinkedByID: uuid.New(), LinkedByName: "Ada",
		LiveSlug: str("v2-4-0"), LiveVersion: str("2.4.0"),
	}
}

func TestALiveReleaseLinkShowsTheReleasesSlugAndVersion(t *testing.T) {
	row := liveReleaseLinkRow()

	link, err := ToReleaseLink(row)
	require.NoError(t, err)
	require.Equal(t, &schema.FeatureReleaseLink{
		ID:       row.ID,
		Release:  schema.FeatureRelease{ID: row.ReleaseID, Slug: "v2-4-0", Version: "2.4.0"},
		LinkedAt: row.LinkedAt.Time,
		LinkedBy: shared.User{ID: row.LinkedByID, Name: "Ada"},
	}, link)
}

func TestALiveReleaseLinkWhoseReleaseIsGoneIsReported(t *testing.T) {
	row := liveReleaseLinkRow()
	row.ReleaseID, row.LiveSlug, row.LiveVersion = nil, nil, nil
	_, err := ToReleaseLink(row)
	require.Error(t, err)
}

func TestAnEndedReleaseLinkOutlivesItsRelease(t *testing.T) {
	row := liveReleaseLinkRow()
	endedBy := uuid.New()
	deleted := db.FeatureLinkActionDELETED
	row.ReleaseID, row.LiveSlug, row.LiveVersion = nil, nil, nil
	row.EndedAt, row.EndedByID, row.EndedByName, row.EndedAs = instant(2), &endedBy, str("Grace"), &deleted
	row.CopiedSlug, row.CopiedVersion = str("v2-4-0"), str("2.4.0")

	link, err := ToReleaseLink(row)
	require.NoError(t, err)
	require.Equal(t, schema.FeatureRelease{ID: nil, Slug: "v2-4-0", Version: "2.4.0"}, link.Release)
	require.Equal(t, row.EndedAt.Time, *link.EndedAt)
	require.Equal(t, shared.User{ID: endedBy, Name: "Grace"}, *link.EndedBy)
	require.Equal(t, schema.LinkDeleted, *link.EndedAs)
}

func TestAnEndedReleaseLinkWithoutItsCopyItsAuthorOrItsKindIsReported(t *testing.T) {
	complete := func() db.GetReleaseLinkRow {
		row := liveReleaseLinkRow()
		endedBy, unlinked := uuid.New(), db.FeatureLinkActionUNLINKED
		row.EndedAt, row.EndedByID, row.EndedByName, row.EndedAs = instant(2), &endedBy, str("Grace"), &unlinked
		row.CopiedSlug, row.CopiedVersion = str("v2-4-0"), str("2.4.0")
		return row
	}
	_, err := ToReleaseLink(complete())
	require.NoError(t, err)

	for name, damage := range map[string]func(*db.GetReleaseLinkRow){
		"no slug":               func(r *db.GetReleaseLinkRow) { r.CopiedSlug = nil },
		"no version":            func(r *db.GetReleaseLinkRow) { r.CopiedVersion = nil },
		"no author":             func(r *db.GetReleaseLinkRow) { r.EndedByID = nil },
		"no name of its author": func(r *db.GetReleaseLinkRow) { r.EndedByName = nil },
		"no kind":               func(r *db.GetReleaseLinkRow) { r.EndedAs = nil },
	} {
		row := complete()
		damage(&row)
		_, err := ToReleaseLink(row)
		require.Error(t, err, name)
	}
}
