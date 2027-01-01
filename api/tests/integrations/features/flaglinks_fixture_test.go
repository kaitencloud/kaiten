package features_test

import (
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

// newFlagOn inserts a boolean feature flag of an organization, named "Flag
// <slug>", and returns its id. The flags module has its own tests: the links
// only need a flag to name. Its variants and its default are the shapes the
// flags module reads back, so that deleting it answers the flag its event
// carries.
func newFlagOn(t *testing.T, organizationID uuid.UUID, slug string) uuid.UUID {
	t.Helper()
	id := uuid.New()
	_, err := testServer.Dependencies.DB.Exec(t.Context(),
		`INSERT INTO feature_flags (id, type, variants, name, slug, enabled, event_name, organization_id, default_variant, targeting_rules, metadata)
		 VALUES ($1, 'boolean', '[{"name":"on","value":true},{"name":"off","value":false}]'::jsonb, $2, $3, true, $4, $5,
		         '{"type":"basic","value":"off"}'::jsonb, '[]'::jsonb, '{}'::jsonb)`,
		id, "Flag "+slug, slug, "flag."+slug, organizationID)
	require.NoError(t, err)
	return id
}

// newFlag inserts a flag of the default organization.
func newFlag(t *testing.T, slug string) uuid.UUID {
	t.Helper()
	return newFlagOn(t, testDb.DefaultData.OrganizationID, slug)
}

// renameFlag gives a flag another slug and name, as the flags module does.
func renameFlag(t *testing.T, slug, newSlug, newName string) {
	t.Helper()
	_, err := testServer.Dependencies.DB.Exec(t.Context(),
		`UPDATE feature_flags SET slug = $1, name = $2 WHERE organization_id = $3 AND slug = $4`,
		newSlug, newName, testDb.DefaultData.OrganizationID, slug)
	require.NoError(t, err)
}

func flagLinkPath(feature, flag string) string {
	return "/features/" + feature + "/feature-flags/" + flag
}

// putFlagLink sets a link and returns the raw answer, for the tests that
// expect a refusal or look at the answer's members.
func putFlagLink(t *testing.T, feature, flag string, body any) *http.Response {
	t.Helper()
	return call(t, http.MethodPut, flagLinkPath(feature, flag), body)
}

// roleBody is the body of a link with a role.
func roleBody(role schema.FeatureFlagRole) map[string]any { return map[string]any{"role": role} }

// linkFlag links a flag to a Feature with a role (none for nil), and returns
// the link as answered.
func linkFlag(t *testing.T, feature, flag string, role *schema.FeatureFlagRole) schema.FeatureFlagLink {
	t.Helper()
	var body any
	if role != nil {
		body = roleBody(*role)
	}
	return commonfixture.AssertJSONResponse[schema.FeatureFlagLink](t, putFlagLink(t, feature, flag, body), http.StatusOK)
}

func unlinkFlag(t *testing.T, feature, flag string) {
	t.Helper()
	require.Equal(t, http.StatusNoContent, call(t, http.MethodDelete, flagLinkPath(feature, flag), nil).StatusCode)
}

// linkedFlags lists a Feature's links to flags.
func linkedFlags(t *testing.T, feature string, includeEnded bool) []schema.FeatureFlagLink {
	t.Helper()
	query := ""
	if includeEnded {
		query = "?includeEnded=true"
	}
	return commonfixture.AssertJSONResponse[[]schema.FeatureFlagLink](t,
		call(t, http.MethodGet, "/features/"+feature+"/feature-flags"+query, nil), http.StatusOK)
}

// flagSlugs are the slugs of links' flags, in the links' order.
func flagSlugs(links []schema.FeatureFlagLink) []string {
	out := make([]string, 0, len(links))
	for _, link := range links {
		out = append(out, link.Flag.Slug)
	}
	return out
}

// flagLinkRows is every stored link to a flag of an organization, as JSON,
// for the assertions that a refused or idle write changed nothing at all.
func flagLinkRows(t *testing.T, organizationID uuid.UUID) string {
	t.Helper()
	return commonfixture.RowSnapshot(t, testServer.Dependencies.DB,
		`SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.id), '[]'::jsonb) FROM feature_flag_link l WHERE l.organization_id = $1`, organizationID)
}

// flagLinkEntries counts the FLAG_LINK entries of every Feature of the
// default organization.
func flagLinkEntries(t *testing.T) int {
	t.Helper()
	var count int
	require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
		`SELECT count(*) FROM feature_history WHERE organization_id = $1 AND kind = 'FLAG_LINK'`,
		testDb.DefaultData.OrganizationID).Scan(&count))
	return count
}

func role(r schema.FeatureFlagRole) *schema.FeatureFlagRole { return ptr.To(r) }

// decodeLink reads a link answered with 200.
func decodeLink(t *testing.T, response *http.Response) schema.FeatureFlagLink {
	t.Helper()
	return commonfixture.AssertJSONResponse[schema.FeatureFlagLink](t, response, http.StatusOK)
}

// storedFlag is the stored row of a flag of the default organization, as
// JSON, for the assertions that a link left it as it was.
func storedFlag(t *testing.T, slug string) string {
	t.Helper()
	return commonfixture.RowSnapshot(t, testServer.Dependencies.DB,
		`SELECT to_jsonb(f) FROM feature_flags f WHERE f.organization_id = $1 AND f.slug = $2`, testDb.DefaultData.OrganizationID, slug)
}
