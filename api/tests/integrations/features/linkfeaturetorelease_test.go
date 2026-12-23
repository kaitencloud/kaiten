package features_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
	"github.com/kaitencloud/kaiten/api/tests"
)

func TestLinkFeatureToRelease(t *testing.T) {
	t.Run("ANamedRelease_RecordsTheLinkItsEntryAndItsEventAtOneInstant", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		release := newRelease(t, "v2-4-0", "2.4.0")
		before := getFeature(t, "csv-export")
		row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		stored := storedRelease(t, "v2-4-0")
		mark := markOutbox(t)
		tick()

		raw := answer(t, putReleaseLink(t, "csv-export", "v2-4-0"), http.StatusOK)

		link := decode[schema.FeatureReleaseLink](t, raw)
		require.Equal(t, schema.FeatureRelease{ID: &release.ID, Slug: "v2-4-0", Version: "2.4.0"}, link.Release)
		require.Equal(t, testDb.DefaultData.UserID, link.LinkedBy.ID)
		require.Equal(t, testDb.DefaultData.Name, link.LinkedBy.Name)
		require.Nil(t, link.EndedAt)
		require.Nil(t, link.EndedBy)
		require.Nil(t, link.EndedAs)
		for _, key := range []string{"endedAt", "endedBy", "endedAs"} {
			require.Contains(t, members(t, raw), key, "a live link publishes %s as null, not absent", key)
			require.Nil(t, members(t, raw)[key])
		}
		require.True(t, link.LinkedAt.After(before.CreatedAt))
		require.Equal(t, []schema.FeatureReleaseLink{link}, linkedReleases(t, "csv-export", false))

		rows := decode[[]map[string]any](t, []byte(releaseLinkRows(t, testDb.DefaultData.OrganizationID)))
		require.Len(t, rows, 1)
		require.Equal(t, link.ID.String(), rows[0]["id"])
		require.Equal(t, release.ID.String(), rows[0]["release_id"])
		require.Equal(t, testDb.DefaultData.UserID.String(), rows[0]["linked_by_id"])
		for _, column := range []string{"release_slug", "release_version", "ended_at", "ended_by_id", "ended_as"} {
			require.Nil(t, rows[0][column], "a live entry has no %s", column)
		}

		entry := latest(t, "csv-export")
		require.Equal(t, schema.KindCarried, entry.Kind)
		require.Equal(t, &schema.FeatureCarriedMove{
			Action:  schema.LinkLinked,
			Release: &schema.FeatureRelease{ID: &release.ID, Slug: "v2-4-0", Version: "2.4.0"},
		}, entry.Carried)
		require.Nil(t, entry.Stage)
		require.Nil(t, entry.Target)
		require.Nil(t, entry.FlagLink)
		require.Nil(t, entry.EntitlementLink)
		require.Nil(t, entry.Note)
		require.Equal(t, testDb.DefaultData.UserID, entry.By.ID)
		require.Len(t, history(t, "csv-export"), 2)
		items := members(t, answer(t, call(t, http.MethodGet, "/features/csv-export/history", nil), http.StatusOK))["items"].([]any)
		require.Contains(t, items[0], "carried")
		require.NotContains(t, items[0], "stage")
		require.NotContains(t, items[1], "carried", "only the CARRIED entry has it")

		added := featureEventsSince(t, mark)
		requireEvents(t, added, events.FeatureCarriedChanged)
		changed := decode[schema.FeatureChanged](t, added[0].Data)
		require.Equal(t, entry, changed.Entry)
		require.Equal(t, getFeature(t, "csv-export"), *changed.Feature)
		requireSameInstant(t, link.LinkedAt, entry.OccurredAt, "the link and its entry")
		requireSameInstant(t, entry.OccurredAt, added[0].OccurredAt.Time, "the entry and its event")

		require.Equal(t, before, getFeature(t, "csv-export"), "naming a Release does not touch the Feature")
		require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Equal(t, stored, storedRelease(t, "v2-4-0"), "nor the Release")
	})

	t.Run("TheSameReleaseAgain_AnswersTheEntryAndWritesNothing", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newRelease(t, "v2-4-0", "2.4.0")
		link := linkRelease(t, "csv-export", "v2-4-0")
		rows := releaseLinkRows(t, testDb.DefaultData.OrganizationID)
		entries := history(t, "csv-export")
		mark := markOutbox(t)
		tick()

		again := linkRelease(t, "csv-export", "v2-4-0")

		require.Equal(t, link, again, "the entry as it is: same id, same date")
		require.Equal(t, rows, releaseLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Equal(t, entries, history(t, "csv-export"))
		requireNoFeatureEventSince(t, mark)
	})

	t.Run("AReleaseCanBeNamedForSeveralFeatures_AndAFeatureForSeveralReleases", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFeature(t, minimal("pdf-export"))
		newRelease(t, "v2-4-0", "2.4.0")
		newRelease(t, "v2-5-0", "2.5.0")
		tick()
		first := linkRelease(t, "csv-export", "v2-4-0")
		tick()
		second := linkRelease(t, "pdf-export", "v2-4-0")
		tick()
		third := linkRelease(t, "csv-export", "v2-5-0")

		require.NotEqual(t, first.ID, second.ID)
		require.Equal(t, []schema.FeatureReleaseLink{second}, linkedReleases(t, "pdf-export", false), "the second Feature names it as well")
		require.Equal(t, []schema.FeatureReleaseLink{third, first}, linkedReleases(t, "csv-export", false), "newest first")
		require.Equal(t, 3, carriedEntries(t))
		require.Len(t, history(t, "csv-export"), 3)
		require.Len(t, history(t, "pdf-export"), 2)
	})

	t.Run("AnUnknownFeature_IsNotFound_WhateverTheRelease", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newRelease(t, "v2-4-0", "2.4.0")
		mark := markOutbox(t)

		requireProblem(t, putReleaseLink(t, "pdf-export", "v2-4-0"), http.StatusNotFound, "LinkFeatureToRelease.NotFound")
		requireProblem(t, putReleaseLink(t, "pdf-export", "v9-9-9"), http.StatusNotFound, "LinkFeatureToRelease.NotFound")

		require.Equal(t, "[]", releaseLinkRows(t, testDb.DefaultData.OrganizationID))
		requireNoFeatureEventSince(t, mark)
	})

	t.Run("AnUnknownRelease_IsNotFound_AndNothingIsWritten", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newRelease(t, "v2-4-0", "2.4.0")
		row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		mark := markOutbox(t)

		problem := requireProblem(t, putReleaseLink(t, "csv-export", "v9-9-9"), http.StatusNotFound, "LinkFeatureToRelease.ReleaseNotFound")

		require.Equal(t, `Release "v9-9-9" not found`, problem.Detail)
		require.Equal(t, "[]", releaseLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Len(t, history(t, "csv-export"), 1)
		requireNoFeatureEventSince(t, mark)
	})

	t.Run("WriteFeaturesAloneNamesAndWithdraws_AndTheAnswerNamesTheRelease", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		release := newRelease(t, "v2-4-0", "2.4.0")
		writer := tests.NewTestServer(testDb, tests.TestServerOptions{Scopes: []string{scope.Write(scope.Features)}})
		t.Cleanup(func() { require.NoError(t, writer.Close()) })

		link := decodeReleaseLink(t, callOn(t, writer, http.MethodPut, releaseLinkPath("csv-export", "v2-4-0"), nil))

		require.Equal(t, schema.FeatureRelease{ID: &release.ID, Slug: "v2-4-0", Version: "2.4.0"}, link.Release)
		require.Equal(t, http.StatusNoContent, callOn(t, writer, http.MethodDelete, releaseLinkPath("csv-export", "v2-4-0"), nil).StatusCode)
	})

	t.Run("AnArchivedFeatureCanStillChangeItsReleases", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newRelease(t, "v2-4-0", "2.4.0")
		moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Archived})

		linkRelease(t, "csv-export", "v2-4-0")
		unlinkRelease(t, "csv-export", "v2-4-0")

		require.Equal(t, schema.Archived, getFeature(t, "csv-export").Stage)
	})

	t.Run("ANamedRelease_NeverMakesAFeatureUndeletable", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newRelease(t, "v2-4-0", "2.4.0")
		linkRelease(t, "csv-export", "v2-4-0")

		require.True(t, getFeature(t, "csv-export").Deletable)
	})
}
