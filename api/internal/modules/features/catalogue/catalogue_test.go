package catalogue

import (
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	shared "github.com/kaitencloud/kaiten/api/internal/shared/user"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

func featureRow() db.Feature {
	at := pgtype.Timestamp{Time: time.Date(2026, time.November, 30, 12, 0, 0, 0, time.UTC), InfinityModifier: pgtype.Finite, Valid: true}
	return db.Feature{
		ID: uuid.New(), OrganizationID: uuid.New(), Slug: "csv-export", Name: "CSV export", Stage: db.FeatureStageBETA,
		StageSince: at, CreatedAt: at, CreatedByID: uuid.New(), UpdatedAt: at, UpdatedByID: uuid.New(),
	}
}

func storedTarget(row *db.Feature, stage db.FeatureStage, unit db.FeatureTargetPeriodUnit, start time.Time) {
	row.TargetStage, row.TargetPeriodUnit = &stage, &unit
	row.TargetPeriodStart = pgtype.Date{Time: start, InfinityModifier: pgtype.Finite, Valid: true}
}

func TestToFeaturePresentsTheRow(t *testing.T) {
	row := featureRow()
	description := "Export any list as a CSV file."
	row.Description = &description
	row.Tags = []string{"export", "reporting"}
	storedTarget(&row, db.FeatureStageGA, db.FeatureTargetPeriodUnitHALF, day(2027, time.July))

	feature, err := ToFeature(row, Joined{Deletable: true, CreatedByName: "Ada", UpdatedByName: "Grace"})
	require.NoError(t, err)
	require.Equal(t, &schema.Feature{
		ID: row.ID, Slug: "csv-export", Name: "CSV export", Description: &description,
		Stage: schema.Beta, StageSince: row.StageSince.Time,
		Target:    &schema.FeatureTarget{Stage: schema.GA, Period: "2027-H2"},
		Tags:      []string{"export", "reporting"},
		Deletable: true,
		CreatedBy: shared.User{ID: row.CreatedByID, Name: "Ada"}, CreatedAt: row.CreatedAt.Time,
		UpdatedBy: shared.User{ID: row.UpdatedByID, Name: "Grace"}, UpdatedAt: row.UpdatedAt.Time,
	}, feature)
}

// tags is always an array in the contract: a row read with none answers an
// empty list, never null.
func TestToFeatureAnswersNoTagsAsAnEmptyList(t *testing.T) {
	feature, err := ToFeature(featureRow(), Joined{})
	require.NoError(t, err)
	require.NotNil(t, feature.Tags)
	require.Empty(t, feature.Tags)
	require.Nil(t, feature.Target)
	require.False(t, feature.Deletable)
}

// A stored target the database's CHECKs should have refused is reported,
// not answered with a period it does not have.
func TestToFeatureReportsATargetItCannotSpell(t *testing.T) {
	misaligned := featureRow()
	storedTarget(&misaligned, db.FeatureStageGA, db.FeatureTargetPeriodUnitQUARTER, day(2027, time.February))
	_, err := ToFeature(misaligned, Joined{})
	require.Error(t, err)

	partial := featureRow()
	stage := db.FeatureStageGA
	partial.TargetStage = &stage
	_, err = ToFeature(partial, Joined{})
	require.Error(t, err)
}

// A write's membership join returns no row for an actor who is no longer an
// active member: that is the house's 403, not a missing row.
func TestWriteErrorRefusesAnActorWhoLeftTheOrganization(t *testing.T) {
	for _, err := range []error{pgx.ErrNoRows, fmt.Errorf("update feature: %w", pgx.ErrNoRows)} {
		var refused *apierrors.Error
		require.ErrorAs(t, WriteError(err), &refused)
		require.Equal(t, "CurrentUser.NotInOrganization", refused.Code)
		require.Equal(t, apierrors.KindForbidden, refused.Kind)
	}

	other := errors.New("connection reset by peer")
	require.Same(t, other, WriteError(other), "every other error is returned as it is")
	require.NoError(t, WriteError(nil))
}

// ReleaseGone reads the refusals that mean the Release a write names was
// deleted under it: a foreign key violation on the link's reference to it or on
// the entry's, and nothing else.
func TestReleaseGoneReadsTheTwoReleaseForeignKeysAlone(t *testing.T) {
	for _, constraint := range []string{"feature_release_link_release_id_fkey", "feature_history_release_id_fkey"} {
		gone := &pgconn.PgError{Code: "23503", ConstraintName: constraint}
		require.True(t, ReleaseGone(gone), constraint)
		require.True(t, ReleaseGone(fmt.Errorf("record entry: %w", gone)), "%s, wrapped", constraint)
		require.False(t, ReleaseGone(&pgconn.PgError{Code: "23514", ConstraintName: constraint}), "%s, not a foreign key violation", constraint)
	}

	require.False(t, ReleaseGone(&pgconn.PgError{Code: "23503", ConstraintName: "feature_history_feature_id_fkey"}), "the Feature's key")
	require.False(t, ReleaseGone(&pgconn.PgError{Code: "23503", ConstraintName: "feature_release_link_feature_id_fkey"}), "the link's Feature key")
	require.False(t, ReleaseGone(errors.New("connection reset by peer")))
	require.False(t, ReleaseGone(nil))
}
