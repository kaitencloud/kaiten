package features_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

// TestEntitlementLinkTenancy: a link names an entitlement of the Feature's own
// organization. Another organization's entitlement is not found, its Feature
// is not found, and a link made in either organization leaves the other's as
// it was. The same slug in two organizations is two entitlements.
func TestEntitlementLinkTenancy(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	neighbour, theirServer := newNeighbourOrganization(t)
	theirFeature := newFeatureOn(t, theirServer, minimal("sso"))
	newFeature(t, minimal("csv-export"))
	newEntitlementOn(t, neighbour, "their-entitlement", kindNumber)
	newEntitlement(t, "our-entitlement")
	ourShared := newEntitlement(t, "shared-slug")
	theirShared := newEntitlementOn(t, neighbour, "shared-slug", kindNumber)
	require.NotEqual(t, ourShared, theirShared)

	theirLink := commonfixture.AssertJSONResponse[schema.FeatureEntitlementLink](t,
		callOn(t, theirServer, http.MethodPut, entitlementLinkPath("sso", "their-entitlement"), nil), http.StatusOK)
	theirRows := entitlementLinkRows(t, neighbour)
	theirEntries := historyRows(t, theirFeature.ID)
	ourRows := entitlementLinkRows(t, testDb.DefaultData.OrganizationID)
	mark := markOutbox(t)

	t.Run("TheirEntitlementIsNotFound", func(t *testing.T) {
		requireProblem(t, putEntitlementLink(t, "csv-export", "their-entitlement"), http.StatusNotFound, "LinkFeatureToEntitlement.EntitlementNotFound")
		requireProblem(t, call(t, http.MethodDelete, entitlementLinkPath("csv-export", "their-entitlement"), nil), http.StatusNotFound, "UnlinkFeatureFromEntitlement.EntitlementNotFound")
		requireProblem(t, callOn(t, theirServer, http.MethodPut, entitlementLinkPath("sso", "our-entitlement"), nil), http.StatusNotFound, "LinkFeatureToEntitlement.EntitlementNotFound")
		require.Equal(t, ourRows, entitlementLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Equal(t, theirRows, entitlementLinkRows(t, neighbour))
	})

	t.Run("TheirFeatureIsNotFound_WhateverTheEntitlement", func(t *testing.T) {
		for _, entitlement := range []string{"our-entitlement", "their-entitlement", "shared-slug"} {
			requireProblem(t, putEntitlementLink(t, "sso", entitlement), http.StatusNotFound, "LinkFeatureToEntitlement.NotFound")
			requireProblem(t, call(t, http.MethodDelete, entitlementLinkPath("sso", entitlement), nil), http.StatusNotFound, "UnlinkFeatureFromEntitlement.NotFound")
		}
		requireProblem(t, call(t, http.MethodGet, "/features/sso/entitlements?includeEnded=true", nil), http.StatusNotFound, "ListFeatureLinkedEntitlements.NotFound")
		require.Equal(t, theirRows, entitlementLinkRows(t, neighbour))
	})

	t.Run("ASlugSharedByTwoEntitlements_IsOurEntitlementForUs", func(t *testing.T) {
		ours := linkEntitlement(t, "csv-export", "shared-slug")
		require.Equal(t, &ourShared, ours.Entitlement.ID)
		theirs := commonfixture.AssertJSONResponse[schema.FeatureEntitlementLink](t,
			callOn(t, theirServer, http.MethodPut, entitlementLinkPath("sso", "shared-slug"), nil), http.StatusOK)
		require.Equal(t, &theirShared, theirs.Entitlement.ID, "both are linked: neither takes the other's entitlement")
		unlinkEntitlement(t, "csv-export", "shared-slug")
		require.Equal(t, http.StatusNoContent, callOn(t, theirServer, http.MethodDelete, entitlementLinkPath("sso", "shared-slug"), nil).StatusCode)
	})

	t.Run("OurListLeavesTheirLinksOut", func(t *testing.T) {
		require.Len(t, linkedEntitlements(t, "csv-export", true), 1, "only the link of our own entitlement, ended")
		theirs := commonfixture.AssertJSONResponse[[]schema.FeatureEntitlementLink](t,
			callOn(t, theirServer, http.MethodGet, "/features/sso/entitlements", nil), http.StatusOK)
		require.Equal(t, []schema.FeatureEntitlementLink{theirLink}, theirs)
	})

	t.Run("EachOrganizationRecordsItsOwnEntriesAndEvents", func(t *testing.T) {
		require.Equal(t, theirEntries+2, historyRows(t, theirFeature.ID), "their link and their unlink of the shared slug")
		require.Len(t, featureEventsSince(t, mark), 2, "ours: the link and the unlink of the shared slug, and nothing of theirs")
		for _, event := range featureEventsSince(t, mark) {
			require.NotContains(t, string(event.Data), theirFeature.ID.String())
			require.NotContains(t, string(event.Data), "their-entitlement")
		}
	})
}
