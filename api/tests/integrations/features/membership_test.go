package features_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	organizationdb "github.com/kaitencloud/kaiten/api/internal/modules/organization/infrastructure/db"
)

// TestAFormerMember_IsRefusedTheWritesThatRecordTheActor: the writes that
// record who made them -- a Feature's creator and last editor, each history
// entry's author -- join the actor's active membership of the organization.
// An actor whose membership was removed is refused with the house's code,
// not a server error, and nothing is written.
func TestAFormerMember_IsRefusedTheWritesThatRecordTheActor(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newFeature(t, with(minimal("csv-export"), map[string]any{"target": target(schema.GA, "2027")}))
	newFlag(t, "new-dashboard")
	newFlag(t, "export-formats")
	linkFlag(t, "csv-export", "new-dashboard", role(schema.RoleGating))
	newEntitlement(t, "seats")
	newEntitlement(t, "storage")
	linkEntitlement(t, "csv-export", "seats")
	newRelease(t, "v2-4-0", "2.4.0")
	newRelease(t, "v2-5-0", "2.5.0")
	linked := linkRelease(t, "csv-export", "v2-4-0")
	releaseRows := releaseLinkRows(t, testDb.DefaultData.OrganizationID)
	row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
	linkRows := flagLinkRows(t, testDb.DefaultData.OrganizationID)
	entitlementRows := entitlementLinkRows(t, testDb.DefaultData.OrganizationID)
	mark := markOutbox(t)
	_, err := organizationdb.New(testServer.Dependencies.DB).DeleteUserOnOrganization(t.Context(), organizationdb.DeleteUserOnOrganizationParams{
		UserID:         testDb.DefaultData.UserID,
		OrganizationID: testDb.DefaultData.OrganizationID,
	})
	require.NoError(t, err)

	for name, c := range map[string]struct {
		method, path string
		body         any
	}{
		"ACreate":              {http.MethodPost, "/features", with(minimal("pdf-export"), map[string]any{"target": target(schema.GA, "2027")})},
		"AnUpdateOfTheDetails": {http.MethodPut, "/features/csv-export", with(minimal("csv-export"), map[string]any{"name": "Renamed", "target": target(schema.GA, "2027")})},
		"AnUpdateOfTheTarget":  {http.MethodPut, "/features/csv-export", with(minimal("csv-export"), map[string]any{"target": target(schema.GA, "2028")})},
		"AChangeOfStage":       {http.MethodPost, "/features/csv-export/change-stage", schema.FeatureStageChange{Stage: schema.Alpha}},
		"ANewLink":             {http.MethodPut, "/features/csv-export/feature-flags/export-formats", roleBody(schema.RoleRollout)},
		"AChangeOfRole":        {http.MethodPut, "/features/csv-export/feature-flags/new-dashboard", roleBody(schema.RoleRollout)},
		"AnUnlink":             {http.MethodDelete, "/features/csv-export/feature-flags/new-dashboard", nil},
		"ANewEntitlementLink":  {http.MethodPut, "/features/csv-export/entitlements/storage", nil},
		"AnEntitlementUnlink":  {http.MethodDelete, "/features/csv-export/entitlements/seats", nil},
		"ANewReleaseNamed":     {http.MethodPut, "/features/csv-export/releases/v2-5-0", nil},
		"AReleaseWithdrawn":    {http.MethodDelete, "/features/csv-export/releases/v2-4-0", nil},
	} {
		t.Run(name, func(t *testing.T) {
			requireProblem(t, call(t, c.method, c.path, c.body), http.StatusForbidden, "CurrentUser.NotInOrganization")
		})
	}

	// Nothing is to be written for a pair already recorded, so no actor is
	// needed; a withdrawal of one that is not recorded is told so first.
	require.Equal(t, linked, linkRelease(t, "csv-export", "v2-4-0"))
	requireProblem(t, call(t, http.MethodDelete, releaseLinkPath("csv-export", "v2-5-0"), nil), http.StatusNotFound, "UnlinkFeatureFromRelease.NotLinked")

	require.Equal(t, releaseRows, releaseLinkRows(t, testDb.DefaultData.OrganizationID), "no Release was named or withdrawn")
	require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
	require.Equal(t, []string{"csv-export"}, slugs(listFeatures(t, "")))
	require.Len(t, history(t, "csv-export"), 5)
	require.Equal(t, linkRows, flagLinkRows(t, testDb.DefaultData.OrganizationID), "no link was made, changed or ended")
	require.Equal(t, entitlementRows, entitlementLinkRows(t, testDb.DefaultData.OrganizationID), "no link of an entitlement either")
	requireNoFeatureEventSince(t, mark)
}
