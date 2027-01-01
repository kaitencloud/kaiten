package features_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
)

func TestUnlinkFeatureFromRelease(t *testing.T) {
	t.Run("AWithdrawal_EndsTheEntryKeepsTheCopyAndRecordsIt", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		release := newRelease(t, "v2-4-0", "2.4.0")
		made := linkRelease(t, "csv-export", "v2-4-0")
		stored := storedRelease(t, "v2-4-0")
		mark := markOutbox(t)
		tick()

		response := call(t, http.MethodDelete, releaseLinkPath("csv-export", "v2-4-0"), nil)
		require.Equal(t, http.StatusNoContent, response.StatusCode)

		require.Empty(t, linkedReleases(t, "csv-export", false), "a live list leaves it out")
		ended := linkedReleases(t, "csv-export", true)
		require.Len(t, ended, 1)
		link := ended[0]
		require.Equal(t, made.ID, link.ID)
		require.Equal(t, schema.FeatureRelease{ID: &release.ID, Slug: "v2-4-0", Version: "2.4.0"}, link.Release, "the copy it kept")
		requireSameInstant(t, made.LinkedAt, link.LinkedAt)
		require.NotNil(t, link.EndedAt)
		require.NotNil(t, link.EndedBy)
		require.Equal(t, testDb.DefaultData.UserID, link.EndedBy.ID)
		require.Equal(t, testDb.DefaultData.Name, link.EndedBy.Name)
		require.Equal(t, ptr.To(schema.LinkUnlinked), link.EndedAs)
		rows := decode[[]map[string]any](t, []byte(releaseLinkRows(t, testDb.DefaultData.OrganizationID)))
		require.Len(t, rows, 1)
		require.Equal(t, "v2-4-0", rows[0]["release_slug"])
		require.Equal(t, "2.4.0", rows[0]["release_version"])
		require.Equal(t, "UNLINKED", rows[0]["ended_as"])

		entry := latest(t, "csv-export")
		require.Equal(t, schema.KindCarried, entry.Kind)
		require.Equal(t, &schema.FeatureCarriedMove{
			Action:  schema.LinkUnlinked,
			Release: &schema.FeatureRelease{ID: &release.ID, Slug: "v2-4-0", Version: "2.4.0"},
		}, entry.Carried)
		require.Len(t, history(t, "csv-export"), 3)
		added := featureEventsSince(t, mark)
		requireEvents(t, added, events.FeatureCarriedChanged)
		changed := decode[schema.FeatureChanged](t, added[0].Data)
		require.Equal(t, entry, changed.Entry)
		require.Equal(t, getFeature(t, "csv-export"), *changed.Feature)
		requireSameInstant(t, *link.EndedAt, entry.OccurredAt, "the end and its entry")
		requireSameInstant(t, entry.OccurredAt, added[0].OccurredAt.Time, "the entry and its event")
		require.True(t, link.EndedAt.After(link.LinkedAt))
		require.Equal(t, stored, storedRelease(t, "v2-4-0"), "the Release is left as it is")
	})

	t.Run("AWithdrawalLeavesTheOtherFeaturesTheReleaseIsNamedFor", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFeature(t, minimal("pdf-export"))
		newRelease(t, "v2-4-0", "2.4.0")
		linkRelease(t, "csv-export", "v2-4-0")
		kept := linkRelease(t, "pdf-export", "v2-4-0")
		mark := markOutbox(t)

		unlinkRelease(t, "csv-export", "v2-4-0")

		require.Empty(t, linkedReleases(t, "csv-export", false))
		require.Equal(t, []schema.FeatureReleaseLink{kept}, linkedReleases(t, "pdf-export", true))
		require.Len(t, history(t, "pdf-export"), 2)
		require.Len(t, featureEventsSince(t, mark), 1)
	})

	t.Run("NamedAgainAfterAWithdrawal_IsANewEntry_AndTheEndedOneIsKept", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newRelease(t, "v2-4-0", "2.4.0")
		first := linkRelease(t, "csv-export", "v2-4-0")
		unlinkRelease(t, "csv-export", "v2-4-0")
		mark := markOutbox(t)
		tick()

		second := linkRelease(t, "csv-export", "v2-4-0")

		require.NotEqual(t, first.ID, second.ID)
		require.Nil(t, second.EndedAt)
		requireEvents(t, featureEventsSince(t, mark), events.FeatureCarriedChanged)
		require.Equal(t, schema.LinkLinked, latest(t, "csv-export").Carried.Action)
		require.Equal(t, []schema.FeatureReleaseLink{second}, linkedReleases(t, "csv-export", false))
		both := linkedReleases(t, "csv-export", true)
		require.Len(t, both, 2, "the Release is listed twice")
		require.Equal(t, second.ID, both[0].ID, "the live entry first")
		require.Equal(t, first.ID, both[1].ID)
		require.NotNil(t, both[1].EndedAt, "the ended one is kept")
		require.Len(t, history(t, "csv-export"), 4)
	})

	t.Run("APairThatIsNotRecorded_IsNotLinked_AndNothingIsWritten", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFeature(t, minimal("pdf-export"))
		for slug, version := range map[string]string{"v1": "1.0.0", "v2": "2.0.0", "v3": "3.0.0", "v4": "4.0.0"} {
			newRelease(t, slug, version)
		}
		linkRelease(t, "pdf-export", "v2")
		linkRelease(t, "csv-export", "v3")
		unlinkRelease(t, "csv-export", "v3")
		moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.GA, ReleaseSlug: ptr.To("v4")})
		rows := releaseLinkRows(t, testDb.DefaultData.OrganizationID)
		entries := history(t, "csv-export")
		mark := markOutbox(t)

		for name, release := range map[string]string{
			"AReleaseNeverNamed":              "v1",
			"AReleaseNamedForAnotherFeature":  "v2",
			"AReleaseThatWasWithdrawn":        "v3",
			"AReleaseAChangeOfStageNamesOnly": "v4",
		} {
			t.Run(name, func(t *testing.T) {
				problem := requireProblem(t, call(t, http.MethodDelete, releaseLinkPath("csv-export", release), nil),
					http.StatusNotFound, "UnlinkFeatureFromRelease.NotLinked")
				require.Equal(t, `Release "`+release+`" is not named for Feature "csv-export"`, problem.Detail)
			})
		}

		require.Equal(t, rows, releaseLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Equal(t, entries, history(t, "csv-export"))
		require.Len(t, history(t, "pdf-export"), 2)
		requireNoFeatureEventSince(t, mark)
	})

	t.Run("AnUnknownFeatureOrRelease_IsNotFound_TheFeatureFirst", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newRelease(t, "v2-4-0", "2.4.0")
		linkRelease(t, "csv-export", "v2-4-0")
		rows := releaseLinkRows(t, testDb.DefaultData.OrganizationID)
		mark := markOutbox(t)

		requireProblem(t, call(t, http.MethodDelete, releaseLinkPath("pdf-export", "v2-4-0"), nil), http.StatusNotFound, "UnlinkFeatureFromRelease.NotFound")
		requireProblem(t, call(t, http.MethodDelete, releaseLinkPath("pdf-export", "v9-9-9"), nil), http.StatusNotFound, "UnlinkFeatureFromRelease.NotFound")
		problem := requireProblem(t, call(t, http.MethodDelete, releaseLinkPath("csv-export", "v9-9-9"), nil), http.StatusNotFound, "UnlinkFeatureFromRelease.ReleaseNotFound")
		require.Equal(t, `Release "v9-9-9" not found`, problem.Detail)

		require.Equal(t, rows, releaseLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Len(t, history(t, "csv-export"), 2)
		requireNoFeatureEventSince(t, mark)
	})
}
