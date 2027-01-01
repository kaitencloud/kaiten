package features_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

// TestFlagLinkTenancy: a link names a flag of the Feature's own organization.
// Another organization's flag is not found, its Feature is not found, and a
// link made in either organization leaves the other's as it was. The same
// slug in two organizations is two flags.
func TestFlagLinkTenancy(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	neighbour, theirServer := newNeighbourOrganization(t)
	theirFeature := newFeatureOn(t, theirServer, minimal("sso"))
	newFeature(t, minimal("csv-export"))
	newFlagOn(t, neighbour, "their-flag")
	newFlag(t, "our-flag")
	ourShared := newFlag(t, "shared-slug")
	theirShared := newFlagOn(t, neighbour, "shared-slug")
	require.NotEqual(t, ourShared, theirShared)

	theirLink := commonfixture.AssertJSONResponse[schema.FeatureFlagLink](t,
		callOn(t, theirServer, http.MethodPut, flagLinkPath("sso", "their-flag"), roleBody(schema.RoleRollout)), http.StatusOK)
	theirRows := flagLinkRows(t, neighbour)
	theirEntries := historyRows(t, theirFeature.ID)
	ourRows := flagLinkRows(t, testDb.DefaultData.OrganizationID)
	mark := markOutbox(t)

	t.Run("TheirFlagIsNotFound", func(t *testing.T) {
		requireProblem(t, putFlagLink(t, "csv-export", "their-flag", roleBody(schema.RoleGating)), http.StatusNotFound, "LinkFeatureToFlag.FlagNotFound")
		requireProblem(t, call(t, http.MethodDelete, flagLinkPath("csv-export", "their-flag"), nil), http.StatusNotFound, "UnlinkFeatureFromFlag.FlagNotFound")
		requireProblem(t, callOn(t, theirServer, http.MethodPut, flagLinkPath("sso", "our-flag"), nil), http.StatusNotFound, "LinkFeatureToFlag.FlagNotFound")
		require.Equal(t, ourRows, flagLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Equal(t, theirRows, flagLinkRows(t, neighbour))
	})

	t.Run("TheirFeatureIsNotFound_WhateverTheFlag", func(t *testing.T) {
		for _, flag := range []string{"our-flag", "their-flag", "shared-slug"} {
			requireProblem(t, putFlagLink(t, "sso", flag, nil), http.StatusNotFound, "LinkFeatureToFlag.NotFound")
			requireProblem(t, call(t, http.MethodDelete, flagLinkPath("sso", flag), nil), http.StatusNotFound, "UnlinkFeatureFromFlag.NotFound")
		}
		requireProblem(t, call(t, http.MethodGet, "/features/sso/feature-flags?includeEnded=true", nil), http.StatusNotFound, "ListFeatureLinkedFlags.NotFound")
		require.Equal(t, theirRows, flagLinkRows(t, neighbour))
	})

	t.Run("ASlugSharedByTwoFlags_IsOurFlagForUs", func(t *testing.T) {
		ours := linkFlag(t, "csv-export", "shared-slug", nil)
		require.Equal(t, &ourShared, ours.Flag.ID)
		theirs := commonfixture.AssertJSONResponse[schema.FeatureFlagLink](t,
			callOn(t, theirServer, http.MethodPut, flagLinkPath("sso", "shared-slug"), nil), http.StatusOK)
		require.Equal(t, &theirShared, theirs.Flag.ID, "both are linked: neither takes the other's flag")
		unlinkFlag(t, "csv-export", "shared-slug")
		require.Equal(t, http.StatusNoContent, callOn(t, theirServer, http.MethodDelete, flagLinkPath("sso", "shared-slug"), nil).StatusCode)
	})

	t.Run("OurListLeavesTheirLinksOut", func(t *testing.T) {
		require.Len(t, linkedFlags(t, "csv-export", true), 1, "only the link of our own flag, ended")
		theirs := commonfixture.AssertJSONResponse[[]schema.FeatureFlagLink](t,
			callOn(t, theirServer, http.MethodGet, "/features/sso/feature-flags", nil), http.StatusOK)
		require.Equal(t, []schema.FeatureFlagLink{theirLink}, theirs)
	})

	t.Run("EachOrganizationRecordsItsOwnEntriesAndEvents", func(t *testing.T) {
		require.Equal(t, theirEntries+2, historyRows(t, theirFeature.ID), "their link and their unlink of the shared slug")
		require.Len(t, featureEventsSince(t, mark), 2, "ours: the link and the unlink of the shared slug, and nothing of theirs")
		for _, event := range featureEventsSince(t, mark) {
			require.NotContains(t, string(event.Data), theirFeature.ID.String())
			require.NotContains(t, string(event.Data), "their-flag")
		}
	})
}
