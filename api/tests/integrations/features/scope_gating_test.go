package features_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
	"github.com/kaitencloud/kaiten/api/tests"
)

// TestFeatureScopes pins the gate of every Feature operation: read:features
// to read, write:features to write. The scope is checked in the facade,
// after Huma has validated the body, so every write below sends a valid one;
// and before the Feature is looked up, so an unknown one is refused alike.
func TestFeatureScopes(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	created := newFeature(t, minimal("csv-export"))
	newFlag(t, "new-dashboard")
	linked := linkFlag(t, "csv-export", "new-dashboard", role(schema.RoleGating))
	newEntitlement(t, "seats")
	linkedEntitlement := linkEntitlement(t, "csv-export", "seats")
	newRelease(t, "v2-4-0", "2.4.0")
	linkedRelease := linkRelease(t, "csv-export", "v2-4-0")
	releaseRows := releaseLinkRows(t, testDb.DefaultData.OrganizationID)
	row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
	linkRows := flagLinkRows(t, testDb.DefaultData.OrganizationID)
	entitlementRows := entitlementLinkRows(t, testDb.DefaultData.OrganizationID)
	mark := markOutbox(t)

	reads := []string{"/features", "/features/csv-export", "/features/csv-export/history", "/features/csv-export/feature-flags", "/features/csv-export/entitlements", "/features/csv-export/releases"}
	writes := []struct {
		method, path string
		body         any
	}{
		{http.MethodPost, "/features", minimal("pdf-export")},
		{http.MethodPut, "/features/csv-export", with(minimal("csv-export"), map[string]any{"name": "Renamed"})},
		{http.MethodPost, "/features/csv-export/change-stage", schema.FeatureStageChange{Stage: schema.Alpha}},
		{http.MethodDelete, "/features/csv-export", nil},
		{http.MethodDelete, "/features/pdf-export", nil},
		{http.MethodPut, "/features/csv-export/feature-flags/new-dashboard", roleBody(schema.RoleRollout)},
		{http.MethodPut, "/features/csv-export/feature-flags/missing-flag", nil},
		{http.MethodDelete, "/features/csv-export/feature-flags/new-dashboard", nil},
		{http.MethodPut, "/features/csv-export/entitlements/seats", nil},
		{http.MethodPut, "/features/csv-export/entitlements/missing-entitlement", nil},
		{http.MethodDelete, "/features/csv-export/entitlements/seats", nil},
		{http.MethodPut, "/features/csv-export/releases/v2-4-0", nil},
		{http.MethodPut, "/features/csv-export/releases/missing-release", nil},
		{http.MethodDelete, "/features/csv-export/releases/v2-4-0", nil},
	}
	requireRefused := func(t *testing.T, server *tests.TestServer, method, path string, body any, required string) {
		t.Helper()
		problem := requireProblem(t, callOn(t, server, method, path, body), http.StatusForbidden, scope.ErrCodeMissingScope)
		require.Equal(t, scope.MissingScopeMessage(required), problem.Detail)
	}

	t.Run("AReadOnlyToken_ReadsButCannotWrite", func(t *testing.T) {
		reader := tests.NewTestServer(testDb, tests.TestServerOptions{Scopes: []string{scope.Read(scope.Features)}})
		t.Cleanup(func() { require.NoError(t, reader.Close()) })

		for _, path := range reads {
			response := callOn(t, reader, http.MethodGet, path, nil)
			require.Equal(t, http.StatusOK, response.StatusCode, path)
		}
		for _, write := range writes {
			t.Run(write.method+" "+write.path, func(t *testing.T) {
				requireRefused(t, reader, write.method, write.path, write.body, scope.Write(scope.Features))
			})
		}
	})

	t.Run("ATokenWithoutReadFeatures_IsRefusedEverything", func(t *testing.T) {
		// The feature flags' scopes belong to another module: they reach no
		// Feature.
		stranger := tests.NewTestServer(testDb, tests.TestServerOptions{
			Scopes: []string{scope.Read(scope.FeatureFlags), scope.Write(scope.FeatureFlags)},
		})
		t.Cleanup(func() { require.NoError(t, stranger.Close()) })

		for _, path := range reads {
			t.Run("GET "+path, func(t *testing.T) {
				requireRefused(t, stranger, http.MethodGet, path, nil, scope.Read(scope.Features))
			})
		}
		for _, write := range writes {
			t.Run(write.method+" "+write.path, func(t *testing.T) {
				requireRefused(t, stranger, write.method, write.path, write.body, scope.Write(scope.Features))
			})
		}
	})

	t.Run("NothingRefusedWasWritten", func(t *testing.T) {
		require.Equal(t, created, getFeature(t, "csv-export"))
		require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Equal(t, []string{"csv-export"}, slugs(listFeatures(t, "")))
		require.Len(t, history(t, "csv-export"), 4)
		require.Equal(t, []schema.FeatureFlagLink{linked}, linkedFlags(t, "csv-export", true))
		require.Equal(t, linkRows, flagLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Equal(t, []schema.FeatureEntitlementLink{linkedEntitlement}, linkedEntitlements(t, "csv-export", true))
		require.Equal(t, entitlementRows, entitlementLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Equal(t, []schema.FeatureReleaseLink{linkedRelease}, linkedReleases(t, "csv-export", true))
		require.Equal(t, releaseRows, releaseLinkRows(t, testDb.DefaultData.OrganizationID))
		requireNoFeatureEventSince(t, mark)
	})
}
