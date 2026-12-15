package features_test

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
)

// tick lets the database clock move past the millisecond of the last write,
// so that the instant the next write takes can be told from it.
func tick() { time.Sleep(5 * time.Millisecond) }

func TestUpdateFeature(t *testing.T) {
	t.Run("TheSlugIsImmutable", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		mark := markOutbox(t)

		requireProblem(t, call(t, http.MethodPut, "/features/csv-export", minimal("csv-exports")),
			http.StatusUnprocessableEntity, "UpdateFeature.ImmutableSlug")

		require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		requireProblem(t, call(t, http.MethodGet, "/features/csv-exports", nil), http.StatusNotFound, "GetFeature.NotFound")
		requireNoFeatureEventSince(t, mark)
	})

	t.Run("TheStageMovesOnlyThroughAChangeOfStage", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		mark := markOutbox(t)

		for _, stage := range []schema.Stage{schema.Alpha, schema.Beta, schema.GA, schema.Deprecated, schema.Archived} {
			problem := requireProblem(t, call(t, http.MethodPut, "/features/csv-export", with(minimal("csv-export"), map[string]any{"stage": stage})),
				http.StatusUnprocessableEntity, "UpdateFeature.StageNotSettable")
			require.Contains(t, problem.Detail, "changeFeatureStage")
		}

		require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Len(t, history(t, "csv-export"), 1)
		requireNoFeatureEventSince(t, mark)
	})

	t.Run("TheStoredStage_OrNone_IsAccepted", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))

		repeated := putFeature(t, "csv-export", map[string]any{"slug": "csv-export", "name": "CSV export", "stage": schema.Planned})
		require.Equal(t, "CSV export", repeated.Name)
		omitted := putFeature(t, "csv-export", map[string]any{"slug": "csv-export", "name": "CSV exports"})
		require.Equal(t, "CSV exports", omitted.Name)
		require.Equal(t, schema.Planned, omitted.Stage)

		moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Beta})
		kept := putFeature(t, "csv-export", map[string]any{"slug": "csv-export", "name": "CSV", "stage": schema.Beta})
		require.Equal(t, schema.Beta, kept.Stage)
		requireProblem(t, call(t, http.MethodPut, "/features/csv-export", map[string]any{"slug": "csv-export", "name": "CSV", "stage": schema.Planned}),
			http.StatusUnprocessableEntity, "UpdateFeature.StageNotSettable")
	})

	t.Run("AnUnknownFeature_IsNotFound", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))

		requireProblem(t, call(t, http.MethodPut, "/features/pdf-export", minimal("pdf-export")), http.StatusNotFound, "UpdateFeature.NotFound")
		require.Equal(t, []string{"csv-export"}, slugs(listFeatures(t, "")), "an update creates nothing")
	})

	t.Run("AChangeOfDetails_AnnouncesBothSides", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		previous := newFeature(t, with(minimal("csv-export"), map[string]any{"description": "Export lists.", "tags": []string{"reporting"}}))

		// Each step changes one member of the Feature the previous step left;
		// a nil value removes the member from the body.
		for _, step := range []struct {
			name   string
			member string
			value  any
		}{
			{"TheName", "name", "CSV export"},
			{"TheDescription", "description", "Export any list."},
			{"TheDescriptionRemoved", "description", nil},
			{"TheTags", "tags", []string{"export", "reporting"}},
			{"TheTagsEmptied", "tags", []string{}},
		} {
			t.Run(step.name, func(t *testing.T) {
				body := map[string]any{"slug": "csv-export", "name": previous.Name, "tags": previous.Tags}
				if previous.Description != nil {
					body["description"] = *previous.Description
				}
				body[step.member] = step.value
				if step.value == nil {
					delete(body, step.member)
				}
				mark := markOutbox(t)
				tick()

				updated := putFeature(t, "csv-export", body)

				require.True(t, updated.UpdatedAt.After(previous.UpdatedAt), "the write dates the row")
				requireSameInstant(t, previous.StageSince, updated.StageSince)
				require.Len(t, history(t, "csv-export"), 1, "a change of details is not history")
				added := featureEventsSince(t, mark)
				requireEvents(t, added, events.FeatureUpdated)
				both := decode[schema.FeatureUpdated](t, added[0].Data)
				require.Equal(t, previous, *both.Before)
				require.Equal(t, updated, *both.After)
				requireSameInstant(t, updated.UpdatedAt, added[0].OccurredAt.Time)
				previous = updated
			})
		}
	})

	t.Run("ATargetSetMovedAndRemoved_EachRecordsATargetEntry", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		created := newFeature(t, minimal("csv-export"))

		quarter := &schema.FeatureTarget{Stage: schema.GA, Period: "2027-Q1"}
		half := &schema.FeatureTarget{Stage: schema.GA, Period: "2027-H2"}
		halfAtBeta := &schema.FeatureTarget{Stage: schema.Beta, Period: "2027-H2"}
		// July: the first day of the second half, but another period.
		july := &schema.FeatureTarget{Stage: schema.Beta, Period: "2027-07"}
		for _, step := range []struct {
			name     string
			from, to *schema.FeatureTarget
		}{
			{"Set", nil, quarter},
			{"MovedToAnotherPeriod", quarter, half},
			{"MovedToAnotherStage", half, halfAtBeta},
			{"MovedToAnotherUnitFromTheSameFirstDay", halfAtBeta, july},
			{"Removed", july, nil},
		} {
			t.Run(step.name, func(t *testing.T) {
				body := minimal("csv-export")
				if step.to != nil {
					body["target"] = step.to
				}
				mark := markOutbox(t)
				tick()

				updated := putFeature(t, "csv-export", body)

				require.Equal(t, step.to, updated.Target)
				require.Equal(t, schema.Planned, updated.Stage)
				requireSameInstant(t, created.StageSince, updated.StageSince, "a change of target is not a change of stage")
				require.True(t, updated.Deletable)
				entry := latest(t, "csv-export")
				require.Equal(t, schema.KindTarget, entry.Kind)
				require.Equal(t, step.from, entry.Target.From)
				require.Equal(t, step.to, entry.Target.To)
				require.Nil(t, entry.Stage)
				require.Nil(t, entry.Note)
				require.Equal(t, testDb.DefaultData.UserID, entry.By.ID)
				requireSameInstant(t, updated.UpdatedAt, entry.OccurredAt, "the row and its entry share the write's instant")

				added := featureEventsSince(t, mark)
				requireEvents(t, added, events.FeatureTargetChanged)
				changed := decode[schema.FeatureChanged](t, added[0].Data)
				require.Equal(t, updated, *changed.Feature)
				require.Equal(t, entry, changed.Entry)
				requireSameInstant(t, entry.OccurredAt, added[0].OccurredAt.Time)
			})
		}

		// A side with no target is null, not absent.
		entries := members(t, answer(t, call(t, http.MethodGet, "/features/csv-export/history", nil), http.StatusOK))["items"].([]any)
		require.Len(t, entries, 6, "the opening STAGE entry and five TARGET entries")
		removed := entries[0].(map[string]any)["target"].(map[string]any)
		require.Contains(t, removed, "to")
		require.Nil(t, removed["to"])
		set := entries[4].(map[string]any)["target"].(map[string]any)
		require.Contains(t, set, "from")
		require.Nil(t, set["from"])
	})

	t.Run("AChangeOfDetailsAndTarget_AnnouncesEach", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		created := newFeature(t, with(minimal("csv-export"), map[string]any{"target": target(schema.GA, "2027-Q1")}))
		mark := markOutbox(t)
		tick()

		updated := putFeature(t, "csv-export", with(minimal("csv-export"), map[string]any{"name": "CSV export", "target": target(schema.GA, "2027-Q2")}))

		added := featureEventsSince(t, mark)
		requireEvents(t, added, events.FeatureUpdated, events.FeatureTargetChanged)
		for _, event := range added {
			requireSameInstant(t, updated.UpdatedAt, event.OccurredAt.Time, "one write, one instant")
		}
		both := decode[schema.FeatureUpdated](t, eventNamed(t, added, events.FeatureUpdated).Data)
		require.Equal(t, created, *both.Before)
		require.Equal(t, updated, *both.After)
		changed := decode[schema.FeatureChanged](t, eventNamed(t, added, events.FeatureTargetChanged).Data)
		require.Equal(t, updated, *changed.Feature)
		require.Equal(t, latest(t, "csv-export"), changed.Entry)
		require.Len(t, history(t, "csv-export"), 3)
	})

	t.Run("AFullReplace_ClearsWhatTheBodyOmits", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		created := newFeature(t, with(minimal("csv-export"), map[string]any{
			"description": "Export lists.", "tags": []string{"reporting"}, "target": target(schema.GA, "2027-Q1"),
		}))
		mark := markOutbox(t)

		raw := answer(t, call(t, http.MethodPut, "/features/csv-export", minimal("csv-export")), http.StatusOK)

		updated := decode[schema.Feature](t, raw)
		require.Nil(t, updated.Description)
		require.Empty(t, updated.Tags)
		require.Nil(t, updated.Target)
		body := members(t, raw)
		require.NotContains(t, body, "description")
		require.NotContains(t, body, "target")
		require.Equal(t, []any{}, body["tags"])
		require.Equal(t, updated, getFeature(t, "csv-export"))

		entry := latest(t, "csv-export")
		require.Equal(t, created.Target, entry.Target.From)
		require.Nil(t, entry.Target.To)
		requireEvents(t, featureEventsSince(t, mark), events.FeatureUpdated, events.FeatureTargetChanged)
	})

	t.Run("APutThatChangesNothing_WritesNothing", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, with(minimal("csv-export"), map[string]any{
			"description": "Export lists.", "tags": []string{"reporting", "export"}, "target": target(schema.GA, "2027-Q1"),
		}))
		moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Beta})
		raw := answer(t, call(t, http.MethodGet, "/features/csv-export", nil), http.StatusOK)
		read := decode[schema.Feature](t, raw)
		row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		entries := len(history(t, "csv-export"))
		mark := markOutbox(t)
		tick()

		for name, body := range map[string]any{
			"TheReadVerbatim": json.RawMessage(raw),
			"TheTagsInAnotherOrderAndRepeated": with(minimal("csv-export"), map[string]any{
				"name": read.Name, "description": read.Description, "tags": []string{"reporting", "export", "reporting"},
				"target": target(schema.GA, "2027-Q1"),
			}),
			"TheStoredStage": with(minimal("csv-export"), map[string]any{
				"name": read.Name, "description": read.Description, "tags": read.Tags, "target": read.Target, "stage": schema.Beta,
			}),
		} {
			t.Run(name, func(t *testing.T) {
				require.Equal(t, read, putFeature(t, "csv-export", body))
			})
		}

		require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"), "not even updated_at moved")
		require.Len(t, history(t, "csv-export"), entries)
		requireNoFeatureEventSince(t, mark)
	})

	t.Run("AnInvalidFeature_IsRefusedAndWritesNothing", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		mark := markOutbox(t)

		for name, body := range map[string]map[string]any{
			"a tag in capitals":      with(minimal("csv-export"), map[string]any{"tags": []string{"Export"}}),
			"a NUL in a tag":         with(minimal("csv-export"), map[string]any{"tags": []string{"export\x00"}}),
			"a week as the period":   with(minimal("csv-export"), map[string]any{"target": target(schema.GA, "2027-W12")}),
			"no name":                {"slug": "csv-export"},
			"an unknown stage":       with(minimal("csv-export"), map[string]any{"stage": "SHIPPED"}),
			"a target without stage": with(minimal("csv-export"), map[string]any{"target": map[string]any{"period": "2027"}}),
		} {
			t.Run(name, func(t *testing.T) {
				requireProblem(t, call(t, http.MethodPut, "/features/csv-export", body), http.StatusUnprocessableEntity, "UNPROCESSABLE")
			})
		}
		// A NUL in a free text passes the schema; the catalogue refuses it.
		for name, body := range map[string]map[string]any{
			"a NUL in the name":        with(minimal("csv-export"), map[string]any{"name": "\x00"}),
			"a NUL in the description": with(minimal("csv-export"), map[string]any{"description": "Export\x00any list."}),
		} {
			t.Run(name, func(t *testing.T) {
				requireProblem(t, call(t, http.MethodPut, "/features/csv-export", body), http.StatusUnprocessableEntity, "UpdateFeature.InvalidFeature")
			})
		}

		require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		requireNoFeatureEventSince(t, mark)
	})
}
