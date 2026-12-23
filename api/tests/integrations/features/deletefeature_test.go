package features_test

import (
	"io"
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
)

func TestDeleteFeature(t *testing.T) {
	t.Run("AFeatureThatNeverLeftPlanned_IsDeletedWithItsHistory", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, with(minimal("csv-export"), map[string]any{"tags": []string{"reporting"}, "target": target(schema.GA, "2027-Q1")}))
		// Its details and its target may change: that is not leaving PLANNED.
		putFeature(t, "csv-export", with(minimal("csv-export"), map[string]any{"name": "CSV export", "target": target(schema.GA, "2027-Q2")}))
		gone := getFeature(t, "csv-export")
		require.True(t, gone.Deletable)
		require.Len(t, history(t, "csv-export"), 3)
		mark := markOutbox(t)

		response := call(t, http.MethodDelete, "/features/csv-export", nil)

		require.Equal(t, http.StatusNoContent, response.StatusCode)
		body, err := io.ReadAll(response.Body)
		require.NoError(t, err)
		require.Empty(t, body)
		requireProblem(t, call(t, http.MethodGet, "/features/csv-export", nil), http.StatusNotFound, "GetFeature.NotFound")
		requireProblem(t, call(t, http.MethodGet, "/features/csv-export/history", nil), http.StatusNotFound, "ListFeatureHistory.NotFound")
		require.Zero(t, historyRows(t, gone.ID), "its history went with it")
		require.Empty(t, listFeatures(t, "").Items)

		added := featureEventsSince(t, mark)
		requireEvents(t, added, events.FeatureDeleted)
		require.Equal(t, gone, decode[schema.Feature](t, added[0].Data), "FEATURE_DELETED carries the Feature as it was")
		require.False(t, added[0].OccurredAt.Time.Before(gone.UpdatedAt))

		// The slug is free again, for a Feature with a history of its own.
		again := newFeature(t, minimal("csv-export"))
		require.NotEqual(t, gone.ID, again.ID)
		require.Len(t, history(t, "csv-export"), 1)
	})

	t.Run("AFeatureWithReleasesNamed_GoesWithItsEntries", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		created := newFeature(t, minimal("csv-export"))
		newRelease(t, "v2-4-0", "2.4.0")
		newRelease(t, "v2-5-0", "2.5.0")
		linkRelease(t, "csv-export", "v2-4-0")
		unlinkRelease(t, "csv-export", "v2-4-0")
		linkRelease(t, "csv-export", "v2-5-0")
		release := storedRelease(t, "v2-4-0")
		other := storedRelease(t, "v2-5-0")
		require.True(t, getFeature(t, "csv-export").Deletable)
		mark := markOutbox(t)

		require.Equal(t, http.StatusNoContent, call(t, http.MethodDelete, "/features/csv-export", nil).StatusCode)

		require.Zero(t, historyRows(t, created.ID), "its history went with it")
		require.Equal(t, "[]", releaseLinkRows(t, testDb.DefaultData.OrganizationID), "and so did its entries, live or ended")
		requireEvents(t, featureEventsSince(t, mark), events.FeatureDeleted)
		require.Equal(t, release, storedRelease(t, "v2-4-0"), "the Releases are untouched")
		require.Equal(t, other, storedRelease(t, "v2-5-0"))

		// Nothing of the Feature is left to hold them: both can be deleted,
		// and neither deletion says anything of a Feature.
		require.Equal(t, http.StatusNoContent, deleteRelease(t, "v2-4-0").StatusCode)
		require.Equal(t, http.StatusNoContent, deleteRelease(t, "v2-5-0").StatusCode)
		requireEvents(t, featureEventsSince(t, mark), events.FeatureDeleted)
	})

	t.Run("AFeatureThatLeftPlanned_IsRefused", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		for _, c := range []struct {
			name  string
			body  map[string]any
			moves []schema.Stage
		}{
			{"EvenBackAtPlanned", minimal("back-at-planned"), []schema.Stage{schema.Alpha, schema.Planned}},
			{"Archived", minimal("archived"), []schema.Stage{schema.Archived}},
			{"DeclaredAtAnotherStage", with(minimal("declared-at-beta"), map[string]any{"stage": schema.Beta}), nil},
		} {
			t.Run(c.name, func(t *testing.T) {
				slug := c.body["slug"].(string)
				newFeature(t, c.body)
				for _, stage := range c.moves {
					moveTo(t, slug, schema.FeatureStageChange{Stage: stage})
				}
				require.False(t, getFeature(t, slug).Deletable)
				row := featureRow(t, testDb.DefaultData.OrganizationID, slug)
				entries := history(t, slug)
				mark := markOutbox(t)

				problem := requireProblem(t, call(t, http.MethodDelete, "/features/"+slug, nil), http.StatusConflict, "DeleteFeature.LeftPlanned")

				require.Contains(t, problem.Detail, "ARCHIVED", "the refusal says to archive it instead")
				require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, slug))
				require.Equal(t, entries, history(t, slug))
				requireNoFeatureEventSince(t, mark)
			})
		}
	})

	t.Run("AnUnknownFeature_IsNotFound", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))

		requireProblem(t, call(t, http.MethodDelete, "/features/pdf-export", nil), http.StatusNotFound, "DeleteFeature.NotFound")
		require.Equal(t, []string{"csv-export"}, slugs(listFeatures(t, "")))
	})
}
