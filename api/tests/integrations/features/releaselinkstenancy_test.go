package features_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

// TestReleaseLinkTenancy: an entry names a Release of the Feature's own
// organization. Another organization's Release is not found, its Feature is not
// found, and an entry made in either organization leaves the other's as it was.
// The same slug in two organizations is two Releases.
func TestReleaseLinkTenancy(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	neighbour, theirServer := newNeighbourOrganization(t)
	theirFeature := newFeatureOn(t, theirServer, minimal("sso"))
	newFeature(t, minimal("csv-export"))
	newReleaseOn(t, theirServer, "their-release", "1.0.0")
	newRelease(t, "our-release", "1.0.0")
	ourShared := newRelease(t, "shared-slug", "2.0.0")
	theirShared := newReleaseOn(t, theirServer, "shared-slug", "2.0.0")
	require.NotEqual(t, ourShared.ID, theirShared.ID)

	theirLink := commonfixture.AssertJSONResponse[schema.FeatureReleaseLink](t,
		callOn(t, theirServer, http.MethodPut, releaseLinkPath("sso", "their-release"), nil), http.StatusOK)
	theirRows := releaseLinkRows(t, neighbour)
	theirEntries := historyRows(t, theirFeature.ID)
	ourRows := releaseLinkRows(t, testDb.DefaultData.OrganizationID)
	mark := markOutbox(t)

	t.Run("TheirReleaseIsNotFound", func(t *testing.T) {
		requireProblem(t, putReleaseLink(t, "csv-export", "their-release"), http.StatusNotFound, "LinkFeatureToRelease.ReleaseNotFound")
		requireProblem(t, call(t, http.MethodDelete, releaseLinkPath("csv-export", "their-release"), nil), http.StatusNotFound, "UnlinkFeatureFromRelease.ReleaseNotFound")
		requireProblem(t, callOn(t, theirServer, http.MethodPut, releaseLinkPath("sso", "our-release"), nil), http.StatusNotFound, "LinkFeatureToRelease.ReleaseNotFound")
		require.Equal(t, ourRows, releaseLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Equal(t, theirRows, releaseLinkRows(t, neighbour))
	})

	t.Run("TheirFeatureIsNotFound_WhateverTheRelease", func(t *testing.T) {
		for _, release := range []string{"our-release", "their-release", "shared-slug"} {
			requireProblem(t, putReleaseLink(t, "sso", release), http.StatusNotFound, "LinkFeatureToRelease.NotFound")
			requireProblem(t, call(t, http.MethodDelete, releaseLinkPath("sso", release), nil), http.StatusNotFound, "UnlinkFeatureFromRelease.NotFound")
		}
		requireProblem(t, call(t, http.MethodGet, "/features/sso/releases?includeEnded=true", nil), http.StatusNotFound, "ListFeatureLinkedReleases.NotFound")
		require.Equal(t, theirRows, releaseLinkRows(t, neighbour))
	})

	t.Run("ASlugSharedByTwoReleases_IsOurReleaseForUs", func(t *testing.T) {
		ours := linkRelease(t, "csv-export", "shared-slug")
		require.Equal(t, &ourShared.ID, ours.Release.ID)
		theirs := commonfixture.AssertJSONResponse[schema.FeatureReleaseLink](t,
			callOn(t, theirServer, http.MethodPut, releaseLinkPath("sso", "shared-slug"), nil), http.StatusOK)
		require.Equal(t, &theirShared.ID, theirs.Release.ID, "each names its own")
		unlinkRelease(t, "csv-export", "shared-slug")
		require.Equal(t, http.StatusNoContent, callOn(t, theirServer, http.MethodDelete, releaseLinkPath("sso", "shared-slug"), nil).StatusCode)
	})

	t.Run("OurListLeavesTheirEntriesOut", func(t *testing.T) {
		require.Len(t, linkedReleases(t, "csv-export", true), 1, "only the entry of our own Release, ended")
		theirs := commonfixture.AssertJSONResponse[[]schema.FeatureReleaseLink](t,
			callOn(t, theirServer, http.MethodGet, "/features/sso/releases", nil), http.StatusOK)
		require.Equal(t, []schema.FeatureReleaseLink{theirLink}, theirs)
	})

	t.Run("EachOrganizationRecordsItsOwnEntriesAndEvents", func(t *testing.T) {
		require.Equal(t, theirEntries+2, historyRows(t, theirFeature.ID), "their link and their withdrawal of the shared slug")
		require.Len(t, featureEventsSince(t, mark), 2, "ours: the link and the withdrawal of the shared slug, and nothing of theirs")
		for _, event := range featureEventsSince(t, mark) {
			require.NotContains(t, string(event.Data), theirFeature.ID.String())
			require.NotContains(t, string(event.Data), "their-release")
		}
	})
}
