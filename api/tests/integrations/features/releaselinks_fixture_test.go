package features_test

import (
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

func releaseLinkPath(feature, release string) string {
	return "/features/" + feature + "/releases/" + release
}

// putReleaseLink names a Release for a Feature and returns the raw answer, for
// the tests that expect a refusal or look at the answer's members.
func putReleaseLink(t *testing.T, feature, release string) *http.Response {
	t.Helper()
	return call(t, http.MethodPut, releaseLinkPath(feature, release), nil)
}

// linkRelease names a Release for a Feature and returns the entry as answered.
func linkRelease(t *testing.T, feature, release string) schema.FeatureReleaseLink {
	t.Helper()
	return decodeReleaseLink(t, putReleaseLink(t, feature, release))
}

func unlinkRelease(t *testing.T, feature, release string) {
	t.Helper()
	require.Equal(t, http.StatusNoContent, call(t, http.MethodDelete, releaseLinkPath(feature, release), nil).StatusCode)
}

// linkedReleases lists the Releases named for a Feature.
func linkedReleases(t *testing.T, feature string, includeEnded bool) []schema.FeatureReleaseLink {
	t.Helper()
	query := ""
	if includeEnded {
		query = "?includeEnded=true"
	}
	return commonfixture.AssertJSONResponse[[]schema.FeatureReleaseLink](t,
		call(t, http.MethodGet, "/features/"+feature+"/releases"+query, nil), http.StatusOK)
}

// releaseSlugs are the slugs of links' Releases, in the links' order.
func releaseSlugs(links []schema.FeatureReleaseLink) []string {
	out := make([]string, 0, len(links))
	for _, link := range links {
		out = append(out, link.Release.Slug)
	}
	return out
}

// releaseLinkRows is every stored link to a Release of an organization, as
// JSON, for the assertions that a refused or idle write changed nothing at all.
func releaseLinkRows(t *testing.T, organizationID any) string {
	t.Helper()
	return commonfixture.RowSnapshot(t, testServer.Dependencies.DB,
		`SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.id), '[]'::jsonb) FROM feature_release_link l WHERE l.organization_id = $1`, organizationID)
}

// carriedEntries counts the CARRIED entries of every Feature of the default
// organization.
func carriedEntries(t *testing.T) int {
	t.Helper()
	var count int
	require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
		`SELECT count(*) FROM feature_history WHERE organization_id = $1 AND kind = 'CARRIED'`,
		testDb.DefaultData.OrganizationID).Scan(&count))
	return count
}

// decodeReleaseLink reads an entry answered with 200.
func decodeReleaseLink(t *testing.T, response *http.Response) schema.FeatureReleaseLink {
	t.Helper()
	return commonfixture.AssertJSONResponse[schema.FeatureReleaseLink](t, response, http.StatusOK)
}

// storedRelease is the stored row of a Release of the default organization, as
// JSON, for the assertions that a write left it as it was.
func storedRelease(t *testing.T, slug string) string {
	t.Helper()
	return commonfixture.RowSnapshot(t, testServer.Dependencies.DB,
		`SELECT to_jsonb(r) FROM release r WHERE r.organization_id = $1 AND r.slug = $2`, testDb.DefaultData.OrganizationID, slug)
}

// deleteRelease deletes a Release through the releases module's own route.
func deleteRelease(t *testing.T, slug string) *http.Response {
	t.Helper()
	return call(t, http.MethodDelete, "/releases/"+slug, nil)
}

// releaseExists says whether the default organization still has the Release.
func releaseExists(t *testing.T, slug string) bool {
	t.Helper()
	var exists bool
	require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
		`SELECT EXISTS (SELECT 1 FROM release WHERE organization_id = $1 AND slug = $2)`, testDb.DefaultData.OrganizationID, slug).Scan(&exists))
	return exists
}

// deployRelease puts the Release on a new deployment Zone, through the zones
// module's own route: a Release that was deployed cannot be deleted.
func deployRelease(t *testing.T, releaseID uuid.UUID) {
	t.Helper()
	response := call(t, http.MethodPost, "/deployment-zones", map[string]any{
		"name": "Zone " + releaseID.String(), "slug": "zone-" + releaseID.String(), "type": "production",
		"description": "A zone that runs the Release", "releaseId": releaseID,
	})
	require.Equal(t, http.StatusCreated, response.StatusCode)
}

// historyReleaseIDs are the Release ids the CARRIED entries of a Feature hold,
// in the order they were recorded: null once the Release is deleted.
func historyReleaseIDs(t *testing.T, featureID uuid.UUID) []*uuid.UUID {
	t.Helper()
	rows, err := testServer.Dependencies.DB.Query(t.Context(),
		`SELECT release_id FROM feature_history WHERE feature_id = $1 AND kind = 'CARRIED' ORDER BY seq`, featureID)
	require.NoError(t, err)
	defer rows.Close()
	var ids []*uuid.UUID
	for rows.Next() {
		var id *uuid.UUID
		require.NoError(t, rows.Scan(&id))
		ids = append(ids, id)
	}
	require.NoError(t, rows.Err())
	return ids
}
