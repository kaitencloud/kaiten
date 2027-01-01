package features_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

// TestFeatureTenancy pins the tenancy of every Feature entry point. Each one
// filters on the caller's organization: another organization's Feature is
// reported missing, never listed, never written, and its Release is never
// named. The composite keys of feature_history back the filter up.
func TestFeatureTenancy(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	neighbour, theirServer := newNeighbourOrganization(t)
	theirSSO := newFeatureOn(t, theirServer, with(minimal("sso"), map[string]any{"target": target(schema.GA, "2027-Q1")}))
	theirTwin := newFeatureOn(t, theirServer, minimal("csv-export"))
	theirRelease := newReleaseOn(t, theirServer, "v2-4-0", "2.4.0")
	ours := newFeature(t, minimal("csv-export"))

	theirRows := map[string]string{"sso": featureRow(t, neighbour, "sso"), "csv-export": featureRow(t, neighbour, "csv-export")}
	theirEntries := map[string]int{"sso": historyRows(t, theirSSO.ID), "csv-export": historyRows(t, theirTwin.ID)}

	t.Run("TheirFeatureIsNotFoundAtAnyEntryPoint", func(t *testing.T) {
		for _, c := range []struct {
			method, path string
			body         any
			code         string
		}{
			{http.MethodGet, "/features/sso", nil, "GetFeature.NotFound"},
			{http.MethodGet, "/features/sso/history", nil, "ListFeatureHistory.NotFound"},
			{http.MethodPut, "/features/sso", minimal("sso"), "UpdateFeature.NotFound"},
			{http.MethodPost, "/features/sso/change-stage", schema.FeatureStageChange{Stage: schema.Alpha}, "ChangeFeatureStage.NotFound"},
			{http.MethodDelete, "/features/sso", nil, "DeleteFeature.NotFound"},
			{http.MethodPut, "/features/sso/feature-flags/their-flag", roleBody(schema.RoleGating), "LinkFeatureToFlag.NotFound"},
			{http.MethodDelete, "/features/sso/feature-flags/their-flag", nil, "UnlinkFeatureFromFlag.NotFound"},
			{http.MethodGet, "/features/sso/feature-flags", nil, "ListFeatureLinkedFlags.NotFound"},
			{http.MethodPut, "/features/sso/entitlements/their-entitlement", nil, "LinkFeatureToEntitlement.NotFound"},
			{http.MethodDelete, "/features/sso/entitlements/their-entitlement", nil, "UnlinkFeatureFromEntitlement.NotFound"},
			{http.MethodGet, "/features/sso/entitlements", nil, "ListFeatureLinkedEntitlements.NotFound"},
			{http.MethodPut, "/features/sso/releases/v2-4-0", nil, "LinkFeatureToRelease.NotFound"},
			{http.MethodDelete, "/features/sso/releases/v2-4-0", nil, "UnlinkFeatureFromRelease.NotFound"},
			{http.MethodGet, "/features/sso/releases", nil, "ListFeatureLinkedReleases.NotFound"},
		} {
			t.Run(c.method+" "+c.path, func(t *testing.T) {
				requireProblem(t, call(t, c.method, c.path, c.body), http.StatusNotFound, c.code)
			})
		}
	})

	t.Run("TheListLeavesTheirFeaturesOut", func(t *testing.T) {
		page := listFeatures(t, "")
		require.Len(t, page.Items, 1)
		require.Equal(t, ours.ID, page.Items[0].ID)
		require.Empty(t, listFeatures(t, "?stage=GA&stage=PLANNED&tag=missing").Items)
	})

	t.Run("ASlugIsUniquePerOrganization", func(t *testing.T) {
		require.NotEqual(t, theirTwin.ID, ours.ID)
		require.Equal(t, ours.ID, getFeature(t, "csv-export").ID)
	})

	t.Run("TheirReleaseIsNotFound", func(t *testing.T) {
		requireProblem(t, call(t, http.MethodPost, "/features/csv-export/change-stage",
			schema.FeatureStageChange{Stage: schema.GA, ReleaseSlug: ptr.To("v2-4-0")}),
			http.StatusNotFound, "ChangeFeatureStage.ReleaseNotFound")
		require.Equal(t, schema.Planned, getFeature(t, "csv-export").Stage)
	})

	t.Run("OurWritesLeaveTheirsAsTheyAre", func(t *testing.T) {
		putFeature(t, "csv-export", with(minimal("csv-export"), map[string]any{"name": "Ours", "target": target(schema.Beta, "2027-H1")}))
		require.Equal(t, http.StatusNoContent, call(t, http.MethodDelete, "/features/csv-export", nil).StatusCode)
		again := newFeature(t, minimal("csv-export"))
		// A Release of ours under the slug of theirs is the one a change names.
		ourRelease := newRelease(t, "v2-4-0", "2.4.0")
		moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.GA, ReleaseSlug: ptr.To("v2-4-0")})
		named := latest(t, "csv-export").Stage.Release
		require.Equal(t, &ourRelease.ID, named.ID)
		require.NotEqual(t, theirRelease.ID, ourRelease.ID)
		require.NotEqual(t, again.ID, theirTwin.ID)

		for slug, row := range theirRows {
			require.Equal(t, row, featureRow(t, neighbour, slug), "their %s", slug)
		}
		require.Equal(t, theirEntries["sso"], historyRows(t, theirSSO.ID))
		require.Equal(t, theirEntries["csv-export"], historyRows(t, theirTwin.ID))
	})

	t.Run("EachOrganizationRecordsItsOwnEvents", func(t *testing.T) {
		var theirs []string
		for _, event := range commonfixture.ListOutboxEvents(t, testServer.Dependencies.DB, neighbour) {
			if strings.HasPrefix(event.EventName, "FEATURE_") {
				theirs = append(theirs, event.EventName)
				require.Contains(t, []string{theirSSO.ID.String(), theirTwin.ID.String()}, decode[schema.Feature](t, event.Data).ID.String())
			}
		}
		require.Equal(t, []string{events.FeatureCreated.Name, events.FeatureCreated.Name}, theirs, "their two creations, and nothing of ours")

		for _, event := range featureEventsSince(t, outboxMark{}) {
			require.NotContains(t, string(event.Data), theirSSO.ID.String())
			require.NotContains(t, string(event.Data), theirTwin.ID.String())
		}
	})

	t.Run("TheDatabaseRefusesAHistoryEntryAcrossOrganizations", func(t *testing.T) {
		organizationID, userID := testDb.DefaultData.OrganizationID, testDb.DefaultData.UserID
		own := getFeature(t, "csv-export")

		// An entry of our organization about their Feature.
		_, err := testServer.Dependencies.DB.Exec(t.Context(),
			`INSERT INTO feature_history (organization_id, feature_id, kind, from_stage, to_stage, created_at, created_by_id)
			 VALUES ($1, $2, 'STAGE', 'PLANNED', 'ALPHA', now(), $3)`,
			organizationID, theirTwin.ID, userID)
		requireRefusedBy(t, err, "feature_history_feature_id_fkey")

		// An entry about our Feature naming their Release.
		_, err = testServer.Dependencies.DB.Exec(t.Context(),
			`INSERT INTO feature_history (organization_id, feature_id, kind, from_stage, to_stage,
			                              release_id, release_slug, release_version, created_at, created_by_id)
			 VALUES ($1, $2, 'STAGE', 'GA', 'DEPRECATED', $3, 'v2-4-0', '2.4.0', now(), $4)`,
			organizationID, own.ID, theirRelease.ID, userID)
		requireRefusedBy(t, err, "feature_history_release_id_fkey")
	})
}
