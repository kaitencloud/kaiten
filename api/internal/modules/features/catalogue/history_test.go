package catalogue

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
)

func historyRow(kind db.FeatureHistoryKind) db.FeatureHistory {
	return db.FeatureHistory{
		ID: uuid.New(), Seq: 7, OrganizationID: uuid.New(), FeatureID: uuid.New(), Kind: kind,
		CreatedAt:   pgtype.Timestamp{Time: time.Date(2026, time.November, 30, 12, 0, 0, 0, time.UTC), InfinityModifier: pgtype.Finite, Valid: true},
		CreatedByID: uuid.New(),
	}
}

func TestAStageEntryKeepsItsReleaseCopyOnceTheReleaseIsGone(t *testing.T) {
	row := historyRow(db.FeatureHistoryKindSTAGE)
	from, to := db.FeatureStageBETA, db.FeatureStageGA
	slug, version, note := "v2-4-0", "2.4.0", "Opened to everyone"
	row.FromStage, row.ToStage = &from, &to
	row.ReleaseSlug, row.ReleaseVersion, row.Note = &slug, &version, &note
	// release_id was set to NULL by the Release's deletion.

	entry, err := ToEntry(row, "Ada")
	require.NoError(t, err)
	require.Equal(t, schema.KindStage, entry.Kind)
	require.Equal(t, "Ada", entry.By.Name)
	require.Equal(t, row.CreatedByID, entry.By.ID)
	require.Equal(t, row.CreatedAt.Time, entry.OccurredAt)
	require.Equal(t, &note, entry.Note)
	require.Nil(t, entry.Target)
	require.NotNil(t, entry.Stage)
	require.Equal(t, schema.Beta, *entry.Stage.From)
	require.Equal(t, schema.GA, entry.Stage.To)
	require.Equal(t, &schema.FeatureRelease{ID: nil, Slug: slug, Version: version}, entry.Stage.Release)
}

func TestTheCreationEntryComesFromNoStage(t *testing.T) {
	row := historyRow(db.FeatureHistoryKindSTAGE)
	to := db.FeatureStagePLANNED
	row.ToStage = &to

	entry, err := ToEntry(row, "Ada")
	require.NoError(t, err)
	require.Nil(t, entry.Stage.From)
	require.Nil(t, entry.Stage.Release)
	require.Equal(t, schema.Planned, entry.Stage.To)
}

func TestATargetEntryReadsSetMovedAndRemoved(t *testing.T) {
	quarter, err := ParseTarget(&schema.FeatureTarget{Stage: schema.GA, Period: "2027-Q1"})
	require.NoError(t, err)
	half, err := ParseTarget(&schema.FeatureTarget{Stage: schema.GA, Period: "2027-H2"})
	require.NoError(t, err)

	cases := map[string]struct{ from, to *Target }{
		"set":     {nil, quarter},
		"moved":   {quarter, half},
		"removed": {half, nil},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			row := historyRow(db.FeatureHistoryKindTARGET)
			row.FromTargetStage, row.FromTargetPeriodUnit, row.FromTargetPeriodStart = c.from.Columns()
			row.ToTargetStage, row.ToTargetPeriodUnit, row.ToTargetPeriodStart = c.to.Columns()

			entry, err := ToEntry(row, "Ada")
			require.NoError(t, err)
			require.Equal(t, schema.KindTarget, entry.Kind)
			require.Nil(t, entry.Stage)
			require.NotNil(t, entry.Target)
			wantFrom, err := c.from.Schema()
			require.NoError(t, err)
			wantTo, err := c.to.Schema()
			require.NoError(t, err)
			require.Equal(t, wantFrom, entry.Target.From)
			require.Equal(t, wantTo, entry.Target.To)
		})
	}
}

func TestAStageEntryWithoutItsStageIsReported(t *testing.T) {
	_, err := ToEntry(historyRow(db.FeatureHistoryKindSTAGE), "Ada")
	require.Error(t, err)
}
