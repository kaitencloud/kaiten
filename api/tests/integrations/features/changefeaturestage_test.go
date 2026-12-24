package features_test

import (
	"maps"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
)

func TestChangeFeatureStage(t *testing.T) {
	t.Run("AMove_RecordsAStageEntryAndDatesStageSinceWithIt", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		created := newFeature(t, minimal("csv-export"))
		mark := markOutbox(t)
		tick()

		raw := answer(t, call(t, http.MethodPost, "/features/csv-export/change-stage",
			schema.FeatureStageChange{Stage: schema.Alpha, Note: ptr.To("First customers")}), http.StatusOK)

		require.Equal(t, []any{}, members(t, raw)["warnings"], "warnings is always an array")
		moved := *decode[schema.FeatureStageChangeResult](t, raw).Feature
		require.Equal(t, schema.Alpha, moved.Stage)
		require.False(t, moved.Deletable, "it left PLANNED")
		require.True(t, moved.StageSince.After(created.StageSince), "stageSince moved with the stage")
		requireSameInstant(t, moved.StageSince, moved.UpdatedAt)
		requireSameInstant(t, created.CreatedAt, moved.CreatedAt)
		require.Equal(t, moved, getFeature(t, "csv-export"))

		entry := latest(t, "csv-export")
		require.Equal(t, schema.KindStage, entry.Kind)
		require.Equal(t, ptr.To(schema.Planned), entry.Stage.From)
		require.Equal(t, schema.Alpha, entry.Stage.To)
		require.Nil(t, entry.Stage.Release)
		require.Equal(t, ptr.To("First customers"), entry.Note)
		require.Nil(t, entry.Target)
		require.Equal(t, testDb.DefaultData.UserID, entry.By.ID)
		require.Equal(t, testDb.DefaultData.Name, entry.By.Name)
		requireSameInstant(t, moved.StageSince, entry.OccurredAt, "stageSince is the date of the STAGE entry")

		added := featureEventsSince(t, mark)
		requireEvents(t, added, events.FeatureStageChanged)
		changed := decode[schema.FeatureChanged](t, added[0].Data)
		require.Equal(t, moved, *changed.Feature)
		require.Equal(t, entry, changed.Entry)
		requireSameInstant(t, entry.OccurredAt, added[0].OccurredAt.Time)
		require.Equal(t, []string{"entry", "feature"}, slices.Sorted(maps.Keys(members(t, added[0].Data))), "no warnings in the event")
	})

	t.Run("TheTargetIsLeftAsItIs", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, with(minimal("csv-export"), map[string]any{"target": target(schema.GA, "2027-Q1")}))
		newRelease(t, "v2-4-0", "2.4.0")

		reached := moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.GA, ReleaseSlug: ptr.To("v2-4-0")}).Feature

		require.Equal(t, &schema.FeatureTarget{Stage: schema.GA, Period: "2027-Q1"}, reached.Target,
			"reaching the stage aimed at does not clear the target")
		require.Len(t, history(t, "csv-export"), 3, "the opening STAGE and TARGET entries, and the move: no TARGET entry")
	})

	t.Run("NoMoveIsRefusedForABusinessReason", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		mark := markOutbox(t)

		path := []schema.Stage{schema.Archived, schema.Planned, schema.GA, schema.Alpha, schema.Deprecated, schema.Beta, schema.Archived, schema.GA}
		for _, stage := range path {
			require.Equal(t, stage, moveTo(t, "csv-export", schema.FeatureStageChange{Stage: stage}).Feature.Stage)
		}

		entries := history(t, "csv-export")
		require.Len(t, entries, len(path)+1)
		from := schema.Planned
		for i, stage := range path {
			entry := entries[len(path)-1-i]
			require.NotNil(t, entry.Stage.From, "move %d", i)
			require.Equal(t, from, *entry.Stage.From, "move %d", i)
			require.Equal(t, stage, entry.Stage.To, "move %d", i)
			from = stage
		}
		added := featureEventsSince(t, mark)
		require.Len(t, added, len(path), "archiving is a change of stage like any other")
		for _, event := range added {
			require.Equal(t, events.FeatureStageChanged.Type, event.EventType)
		}
	})

	t.Run("TheGAWarning", func(t *testing.T) {
		t.Run("WithNothingNamingARelease_AMoveToGAWarns", func(t *testing.T) {
			t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
			newFeature(t, minimal("csv-export"))
			mark := markOutbox(t)

			result := moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.GA})

			require.Equal(t, schema.GA, result.Feature.Stage, "the warning does not refuse the move")
			require.Len(t, result.Warnings, 1)
			require.Equal(t, schema.WarningGAWithoutCarrier, result.Warnings[0].Code)
			require.Contains(t, result.Warnings[0].Message, "Release")
			added := featureEventsSince(t, mark)
			requireEvents(t, added, events.FeatureStageChanged)
			require.NotContains(t, string(added[0].Data), schema.WarningGAWithoutCarrier, "a warning is recorded nowhere")
			require.NotContains(t, string(added[0].Data), schema.WarningArchivedWithGrantedInstances, "a warning is recorded nowhere")

			require.Empty(t, moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Deprecated}).Warnings)
			again := moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.GA})
			require.Len(t, again.Warnings, 1, "back at GA, still nothing names a Release")
		})

		t.Run("NamingAReleaseOnTheMove_SilencesIt", func(t *testing.T) {
			t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
			newFeature(t, minimal("csv-export"))
			release := newRelease(t, "v2-4-0", "2.4.0")

			result := moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.GA, ReleaseSlug: ptr.To("v2-4-0")})

			require.NotNil(t, result.Warnings)
			require.Empty(t, result.Warnings)
			require.Equal(t, &schema.FeatureRelease{ID: &release.ID, Slug: "v2-4-0", Version: "2.4.0"}, latest(t, "csv-export").Stage.Release)
		})

		t.Run("AReleaseNamedOnAnEarlierMove_SilencesIt", func(t *testing.T) {
			t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
			newFeature(t, minimal("csv-export"))
			newRelease(t, "v2-4-0", "2.4.0")
			moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Beta, ReleaseSlug: ptr.To("v2-4-0")})

			require.Empty(t, moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.GA}).Warnings)
		})

		t.Run("AReleaseNamedEarlier_StillSilencesItOnceDeleted", func(t *testing.T) {
			t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
			newFeature(t, minimal("csv-export"))
			newRelease(t, "v2-4-0", "2.4.0")
			moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Beta, ReleaseSlug: ptr.To("v2-4-0")})
			require.Equal(t, http.StatusNoContent, call(t, http.MethodDelete, "/releases/v2-4-0", nil).StatusCode)

			require.Empty(t, moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.GA}).Warnings,
				"the entry's copy still records where the Feature came from")
		})

		t.Run("AReleaseNamedAsCarryingTheFeature_SilencesIt", func(t *testing.T) {
			t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
			newFeature(t, minimal("csv-export"))
			newFeature(t, minimal("pdf-export"))
			newRelease(t, "v2-4-0", "2.4.0")
			linkRelease(t, "csv-export", "v2-4-0")

			require.Empty(t, moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.GA}).Warnings)

			other := moveTo(t, "pdf-export", schema.FeatureStageChange{Stage: schema.GA})
			require.Len(t, other.Warnings, 1, "another Feature's entry records nothing for this one")
			require.Equal(t, schema.WarningGAWithoutCarrier, other.Warnings[0].Code)
		})

		t.Run("AnEntryThatHasEnded_DoesNotSilenceIt", func(t *testing.T) {
			t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
			newFeature(t, minimal("csv-export"))
			newFeature(t, minimal("pdf-export"))
			newRelease(t, "v2-4-0", "2.4.0")
			newRelease(t, "v2-5-0", "2.5.0")
			linkRelease(t, "csv-export", "v2-4-0")
			unlinkRelease(t, "csv-export", "v2-4-0")
			linkRelease(t, "pdf-export", "v2-5-0")
			require.Equal(t, http.StatusNoContent, deleteRelease(t, "v2-5-0").StatusCode)

			for _, feature := range []string{"csv-export", "pdf-export"} {
				result := moveTo(t, feature, schema.FeatureStageChange{Stage: schema.GA})
				require.Len(t, result.Warnings, 1, "%s: the entry was withdrawn, or its Release deleted", feature)
				require.Equal(t, schema.WarningGAWithoutCarrier, result.Warnings[0].Code, feature)
				require.Equal(t, "Nothing records where this Feature is carried: no Release is named for it, and no change of its stage names the Release it came with.",
					result.Warnings[0].Message, feature)
			}
		})

		t.Run("OnlyAMoveToGAWarns", func(t *testing.T) {
			t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
			newFeature(t, minimal("csv-export"))

			for _, stage := range []schema.Stage{schema.Alpha, schema.Beta, schema.Deprecated, schema.Archived, schema.Planned} {
				result := moveTo(t, "csv-export", schema.FeatureStageChange{Stage: stage})
				require.NotNil(t, result.Warnings, stage)
				require.Empty(t, result.Warnings, stage)
			}
		})
	})

	t.Run("AReleaseNamedOnAnEntry_CanStillBeDeleted_AndTheEntryKeepsItsCopy", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		release := newRelease(t, "v2-4-0", "2.4.0")
		moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Alpha, ReleaseSlug: ptr.To("v2-4-0"), Note: ptr.To("Shipped in 2.4.0")})
		require.Equal(t, &release.ID, latest(t, "csv-export").Stage.Release.ID)

		require.Equal(t, http.StatusNoContent, call(t, http.MethodDelete, "/releases/v2-4-0", nil).StatusCode)

		entry := latest(t, "csv-export")
		require.Equal(t, &schema.FeatureRelease{ID: nil, Slug: "v2-4-0", Version: "2.4.0"}, entry.Stage.Release)
		require.Equal(t, ptr.To("Shipped in 2.4.0"), entry.Note)
		require.Equal(t, schema.Alpha, entry.Stage.To)
		items := members(t, answer(t, call(t, http.MethodGet, "/features/csv-export/history", nil), http.StatusOK))["items"].([]any)
		copied := items[0].(map[string]any)["stage"].(map[string]any)["release"].(map[string]any)
		require.Contains(t, copied, "id")
		require.Nil(t, copied["id"], "the id of a deleted Release is null")

		// A new Release under the same slug is another Release: the copy does
		// not follow it.
		newRelease(t, "v2-4-0", "2.4.1")
		require.Equal(t, entry, latest(t, "csv-export"))
	})

	t.Run("TheStageItIsAt_IsAConflict", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newRelease(t, "v2-4-0", "2.4.0")
		row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		mark := markOutbox(t)

		requireProblem(t, call(t, http.MethodPost, "/features/csv-export/change-stage", schema.FeatureStageChange{Stage: schema.Planned}),
			http.StatusConflict, "ChangeFeatureStage.AlreadyInStage")
		requireProblem(t, call(t, http.MethodPost, "/features/csv-export/change-stage",
			schema.FeatureStageChange{Stage: schema.Planned, ReleaseSlug: ptr.To("v2-4-0"), Note: ptr.To("Again")}),
			http.StatusConflict, "ChangeFeatureStage.AlreadyInStage")
		// The stage it is at already is answered before a Release it names
		// that does not exist.
		requireProblem(t, call(t, http.MethodPost, "/features/csv-export/change-stage",
			schema.FeatureStageChange{Stage: schema.Planned, ReleaseSlug: ptr.To("v9-9-9")}),
			http.StatusConflict, "ChangeFeatureStage.AlreadyInStage")

		require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Len(t, history(t, "csv-export"), 1)
		requireNoFeatureEventSince(t, mark)

		moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Beta})
		requireProblem(t, call(t, http.MethodPost, "/features/csv-export/change-stage", schema.FeatureStageChange{Stage: schema.Beta}),
			http.StatusConflict, "ChangeFeatureStage.AlreadyInStage")
	})

	t.Run("AnUnknownRelease_IsNotFoundAndWritesNothing", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newRelease(t, "v2-4-0", "2.4.0")
		row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		mark := markOutbox(t)

		requireProblem(t, call(t, http.MethodPost, "/features/csv-export/change-stage",
			schema.FeatureStageChange{Stage: schema.GA, ReleaseSlug: ptr.To("v9-9-9")}),
			http.StatusNotFound, "ChangeFeatureStage.ReleaseNotFound")

		require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Len(t, history(t, "csv-export"), 1)
		requireNoFeatureEventSince(t, mark)
	})

	t.Run("AnUnknownFeature_IsNotFound", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))

		for _, change := range []schema.FeatureStageChange{
			{Stage: schema.Alpha},
			{Stage: schema.GA, ReleaseSlug: ptr.To("v9-9-9")},
		} {
			requireProblem(t, call(t, http.MethodPost, "/features/pdf-export/change-stage", change),
				http.StatusNotFound, "ChangeFeatureStage.NotFound")
		}
	})

	t.Run("TheNoteIsChecked", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		mark := markOutbox(t)

		for name, note := range map[string]string{
			"Empty":                  "",
			"Blank":                  "   ",
			"OnlyTabsAndNewlines":    "\t\n",
			"Over500Characters":      strings.Repeat("é", 501),
			"Over500ASCIICharacters": strings.Repeat("n", 501),
			"ANULCharacter":          "Opened to\x00every customer.",
			"OnlyANULCharacter":      "\x00",
		} {
			t.Run(name, func(t *testing.T) {
				requireProblem(t, call(t, http.MethodPost, "/features/csv-export/change-stage", schema.FeatureStageChange{Stage: schema.Alpha, Note: &note}),
					http.StatusUnprocessableEntity, "ChangeFeatureStage.InvalidNote")
			})
		}
		require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		requireNoFeatureEventSince(t, mark)

		// The bound counts characters, not bytes: 500 of them take 1000.
		longest := strings.Repeat("é", 500)
		moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Alpha, Note: &longest})
		require.Equal(t, &longest, latest(t, "csv-export").Note)
	})

	t.Run("AnInvalidChange_IsRefused", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		mark := markOutbox(t)

		for name, body := range map[string]map[string]any{
			"NoStage":                {},
			"AnUnknownStage":         {"stage": "SHIPPED"},
			"AStageInLowerCase":      {"stage": "ga"},
			"AReleaseSlugOffPattern": {"stage": "GA", "releaseSlug": "Version 2.4"},
		} {
			t.Run(name, func(t *testing.T) {
				requireProblem(t, call(t, http.MethodPost, "/features/csv-export/change-stage", body),
					http.StatusUnprocessableEntity, "UNPROCESSABLE")
			})
		}
		require.Equal(t, schema.Planned, getFeature(t, "csv-export").Stage)
		requireNoFeatureEventSince(t, mark)
	})
}
