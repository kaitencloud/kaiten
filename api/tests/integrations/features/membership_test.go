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
	row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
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
	} {
		t.Run(name, func(t *testing.T) {
			requireProblem(t, call(t, c.method, c.path, c.body), http.StatusForbidden, "CurrentUser.NotInOrganization")
		})
	}

	require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
	require.Equal(t, []string{"csv-export"}, slugs(listFeatures(t, "")))
	require.Len(t, history(t, "csv-export"), 2)
	requireNoFeatureEventSince(t, mark)
}
