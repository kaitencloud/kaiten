package features_test

import (
	"net/http"
	"testing"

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
