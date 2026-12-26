package features_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	shared "github.com/kaitencloud/kaiten/api/internal/shared/user"
)

func TestCreateFeature(t *testing.T) {
	t.Run("WithoutAStage_DeclaresItPlannedAndOpensItsHistory", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		mark := markOutbox(t)

		raw := answer(t, call(t, http.MethodPost, "/features", map[string]any{"slug": "csv-export", "name": "CSV export"}), http.StatusCreated)
		created := decode[schema.Feature](t, raw)

		require.NotEqual(t, uuid.Nil, created.ID)
		require.Equal(t, "csv-export", created.Slug)
		require.Equal(t, "CSV export", created.Name)
		require.Equal(t, schema.Planned, created.Stage)
		require.True(t, created.Deletable, "a Feature that never left PLANNED can be deleted")
		requireSameInstant(t, created.CreatedAt, created.StageSince, "stageSince is the creation's instant")
		requireSameInstant(t, created.CreatedAt, created.UpdatedAt)
		caller := shared.User{ID: testDb.DefaultData.UserID, Name: testDb.DefaultData.Name}
		require.Equal(t, caller, created.CreatedBy, "the caller created it")
		require.Equal(t, caller, created.UpdatedBy, "and is its last editor")
		// tags is always an array; the optional members are absent, not null.
		body := members(t, raw)
		require.Equal(t, []any{}, body["tags"])
		require.NotContains(t, body, "target")
		require.NotContains(t, body, "description")

		require.Equal(t, created, getFeature(t, "csv-export"), "a read answers what the create did")

		entries := history(t, "csv-export")
		require.Len(t, entries, 1)
		opening := entries[0]
		require.Equal(t, schema.KindStage, opening.Kind)
		require.Nil(t, opening.Stage.From, "the opening entry comes from no stage")
		require.Equal(t, schema.Planned, opening.Stage.To)
		require.Nil(t, opening.Stage.Release)
		require.Nil(t, opening.Note)
		require.Nil(t, opening.Target)
		require.Equal(t, testDb.DefaultData.UserID, opening.By.ID)
		require.Equal(t, testDb.DefaultData.Name, opening.By.Name)
		requireSameInstant(t, created.StageSince, opening.OccurredAt)

		added := featureEventsSince(t, mark)
		requireEvents(t, added, events.FeatureCreated)
		require.Equal(t, created, decode[schema.Feature](t, added[0].Data), "FEATURE_CREATED carries the Feature")
		requireSameInstant(t, created.CreatedAt, added[0].OccurredAt.Time, "the event is dated by the write's instant")
	})

	t.Run("AtAnyStage_DeclaresItThere", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		for _, stage := range []schema.Stage{schema.Planned, schema.Alpha, schema.Beta, schema.GA, schema.Deprecated, schema.Archived} {
			t.Run(string(stage), func(t *testing.T) {
				slug := "at-" + strings.ToLower(string(stage))
				created := newFeature(t, with(minimal(slug), map[string]any{"stage": stage}))

				require.Equal(t, stage, created.Stage)
				require.Equal(t, stage == schema.Planned, created.Deletable,
					"only a Feature at PLANNED from its creation can be deleted")
				opening := latest(t, slug)
				require.Nil(t, opening.Stage.From)
				require.Equal(t, stage, opening.Stage.To)
				requireSameInstant(t, created.StageSince, opening.OccurredAt)
			})
		}
	})

	t.Run("WithATargetAndTags_RecordsTheTargetAndAnnouncesOnlyTheCreation", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		mark := markOutbox(t)

		created := newFeature(t, with(minimal("csv-export"), map[string]any{
			"description": "Export any list as a CSV file.",
			"tags":        []string{"reporting", "beta", "reporting", "2027"},
			"target":      target(schema.GA, "2027-Q1"),
		}))

		require.Equal(t, []string{"2027", "beta", "reporting"}, created.Tags, "deduplicated and sorted")
		require.Equal(t, &schema.FeatureTarget{Stage: schema.GA, Period: "2027-Q1"}, created.Target)
		require.Equal(t, "Export any list as a CSV file.", *created.Description)

		entries := history(t, "csv-export")
		require.Len(t, entries, 2)
		require.Equal(t, schema.KindTarget, entries[0].Kind, "newest first: the TARGET entry was recorded after the STAGE one")
		require.Nil(t, entries[0].Stage)
		require.Nil(t, entries[0].Target.From, "a target set from none")
		require.Equal(t, created.Target, entries[0].Target.To)
		require.Equal(t, schema.KindStage, entries[1].Kind)
		for _, entry := range entries {
			requireSameInstant(t, created.CreatedAt, entry.OccurredAt, "one write, one instant")
		}

		requireEvents(t, featureEventsSince(t, mark), events.FeatureCreated)
	})

	t.Run("ASlugTaken_IsAConflictWhileTheFeatureExists", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		first := newFeature(t, minimal("sso"))
		mark := markOutbox(t)

		requireProblem(t, call(t, http.MethodPost, "/features", map[string]any{"slug": "sso", "name": "Single sign-on"}),
			http.StatusConflict, "CreateFeature.SlugConflict")

		// Archiving retires a Feature; it does not free its slug.
		moveTo(t, "sso", schema.FeatureStageChange{Stage: schema.Archived})
		requireProblem(t, call(t, http.MethodPost, "/features", minimal("sso")), http.StatusConflict, "CreateFeature.SlugConflict")

		require.Equal(t, []string{"sso"}, slugs(listFeatures(t, "")))
		require.Equal(t, first.ID, getFeature(t, "sso").ID)
		requireEvents(t, featureEventsSince(t, mark), events.FeatureStageChanged)
	})

	t.Run("AnInvalidFeature_IsRefusedAndWritesNothing", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		mark := markOutbox(t)

		tooManyTags := make([]string, 21)
		for i := range tooManyTags {
			tooManyTags[i] = fmt.Sprintf("tag-%02d", i)
		}
		cases := map[string]map[string]any{
			"a slug off the pattern":       {"slug": "CSV Export", "name": "CSV export"},
			"a one-character slug":         {"slug": "c", "name": "CSV export"},
			"no name":                      {"slug": "csv-export"},
			"an empty name":                {"slug": "csv-export", "name": ""},
			"a name over 100 characters":   {"slug": "csv-export", "name": strings.Repeat("n", 101)},
			"a description over 2000":      with(minimal("csv-export"), map[string]any{"description": strings.Repeat("d", 2001)}),
			"an unknown stage":             with(minimal("csv-export"), map[string]any{"stage": "SHIPPED"}),
			"a tag in capitals":            with(minimal("csv-export"), map[string]any{"tags": []string{"Reporting"}}),
			"a tag with a double hyphen":   with(minimal("csv-export"), map[string]any{"tags": []string{"csv--export"}}),
			"a tag over 50 characters":     with(minimal("csv-export"), map[string]any{"tags": []string{strings.Repeat("t", 51)}}),
			"a NUL in a tag":               with(minimal("csv-export"), map[string]any{"tags": []string{"csv\x00export"}}),
			"more than 20 tags":            with(minimal("csv-export"), map[string]any{"tags": tooManyTags}),
			"a day as the target's period": with(minimal("csv-export"), map[string]any{"target": target(schema.GA, "2027-03-01")}),
			"a fifth quarter":              with(minimal("csv-export"), map[string]any{"target": target(schema.GA, "2027-Q5")}),
			"a target without its period":  with(minimal("csv-export"), map[string]any{"target": map[string]any{"stage": "GA"}}),
			"a target at an unknown stage": with(minimal("csv-export"), map[string]any{"target": target("LATER", "2027")}),
		}
		for name, body := range cases {
			t.Run(name, func(t *testing.T) {
				requireProblem(t, call(t, http.MethodPost, "/features", body), http.StatusUnprocessableEntity, "UNPROCESSABLE")
			})
		}
		// The schema lets a NUL through in a free text, as JSON writes it
		// (\u0000); the catalogue refuses it before Postgres answers it with
		// an error.
		for name, body := range map[string]map[string]any{
			"a NUL in the name":        {"slug": "csv-export", "name": "CSV\x00export"},
			"a NUL in the description": with(minimal("csv-export"), map[string]any{"description": "Export any list.\x00"}),
		} {
			t.Run(name, func(t *testing.T) {
				requireProblem(t, call(t, http.MethodPost, "/features", body), http.StatusUnprocessableEntity, "CreateFeature.InvalidFeature")
			})
		}

		require.Empty(t, listFeatures(t, "").Items)
		requireNoFeatureEventSince(t, mark)
	})
}
