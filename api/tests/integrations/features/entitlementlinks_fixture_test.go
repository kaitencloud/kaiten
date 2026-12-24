package features_test

import (
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

// entitlementKind is a kind of entitlement a test inserts: the four types, and
// the two shapes of a NUMBER that the links treat differently from the rest or
// that the catalogue offers separately.
type entitlementKind string

const (
	kindBoolean     entitlementKind = "BOOLEAN"
	kindNumber      entitlementKind = "NUMBER"
	kindConfig      entitlementKind = "CONFIG"
	kindAICredit    entitlementKind = "NUMBER_AI_CREDIT"
	kindPerResource entitlementKind = "PER_RESOURCE"
	kindCombined    entitlementKind = "COMBINED"
)

// newEntitlementOn inserts an entitlement of an organization, named
// "Entitlement <slug>", and returns its id. The entitlements module has its
// own tests: the links only need an entitlement to name.
func newEntitlementOn(t *testing.T, organizationID uuid.UUID, slug string, kind entitlementKind) uuid.UUID {
	t.Helper()
	columns := map[entitlementKind]struct{ typ, aggregation, scope, source string }{
		kindBoolean:     {"BOOLEAN", "", "INSTANCE", "CALCULATED_USAGE"},
		kindNumber:      {"NUMBER", "SUM", "INSTANCE", "CALCULATED_USAGE"},
		kindConfig:      {"CONFIG", "", "INSTANCE", "CALCULATED_USAGE"},
		kindAICredit:    {"NUMBER_AI_CREDIT", "SUM", "INSTANCE", "CALCULATED_USAGE"},
		kindPerResource: {"NUMBER", "SUM", "RESOURCE", "CALCULATED_USAGE"},
		kindCombined:    {"NUMBER", "SUM", "INSTANCE", "COMBINED_USAGE"},
	}[kind]
	require.NotEmpty(t, columns.typ, "unknown kind %q", kind)
	id := uuid.New()
	_, err := testServer.Dependencies.DB.Exec(t.Context(),
		`INSERT INTO entitlement (id, name, slug, type, aggregation_method, limit_scope, usage_source, organization_id)
		 VALUES ($1, $2, $3, $4::entitlement_type, NULLIF($5, '')::aggregation_method, $6::entitlement_limit_scope, $7::entitlement_usage_source, $8)`,
		id, "Entitlement "+slug, slug, columns.typ, columns.aggregation, columns.scope, columns.source, organizationID)
	require.NoError(t, err)
	return id
}

// newEntitlement inserts a NUMBER entitlement of the default organization.
func newEntitlement(t *testing.T, slug string) uuid.UUID {
	t.Helper()
	return newEntitlementOn(t, testDb.DefaultData.OrganizationID, slug, kindNumber)
}

// renameEntitlement gives an entitlement another name, as the entitlements
// module does: its slug cannot change.
func renameEntitlement(t *testing.T, slug, newName string) {
	t.Helper()
	_, err := testServer.Dependencies.DB.Exec(t.Context(),
		`UPDATE entitlement SET name = $1 WHERE organization_id = $2 AND slug = $3`,
		newName, testDb.DefaultData.OrganizationID, slug)
	require.NoError(t, err)
}

func entitlementLinkPath(feature, entitlement string) string {
	return "/features/" + feature + "/entitlements/" + entitlement
}

// putEntitlementLink sets a link and returns the raw answer, for the tests
// that expect a refusal or look at the answer's members.
func putEntitlementLink(t *testing.T, feature, entitlement string) *http.Response {
	t.Helper()
	return call(t, http.MethodPut, entitlementLinkPath(feature, entitlement), nil)
}

// linkEntitlement links an entitlement to a Feature and returns the link as
// answered.
func linkEntitlement(t *testing.T, feature, entitlement string) schema.FeatureEntitlementLink {
	t.Helper()
	return decodeEntitlementLink(t, putEntitlementLink(t, feature, entitlement))
}

func unlinkEntitlement(t *testing.T, feature, entitlement string) {
	t.Helper()
	require.Equal(t, http.StatusNoContent, call(t, http.MethodDelete, entitlementLinkPath(feature, entitlement), nil).StatusCode)
}

// linkedEntitlements lists a Feature's links to entitlements.
func linkedEntitlements(t *testing.T, feature string, includeEnded bool) []schema.FeatureEntitlementLink {
	t.Helper()
	query := ""
	if includeEnded {
		query = "?includeEnded=true"
	}
	return commonfixture.AssertJSONResponse[[]schema.FeatureEntitlementLink](t,
		call(t, http.MethodGet, "/features/"+feature+"/entitlements"+query, nil), http.StatusOK)
}

// entitlementSlugs are the slugs of links' entitlements, in the links' order.
func entitlementSlugs(links []schema.FeatureEntitlementLink) []string {
	out := make([]string, 0, len(links))
	for _, link := range links {
		out = append(out, link.Entitlement.Slug)
	}
	return out
}

// entitlementLinkRows is every stored link to an entitlement of an
// organization, as JSON, for the assertions that a refused or idle write
// changed nothing at all.
func entitlementLinkRows(t *testing.T, organizationID uuid.UUID) string {
	t.Helper()
	return commonfixture.RowSnapshot(t, testServer.Dependencies.DB,
		`SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.id), '[]'::jsonb) FROM feature_entitlement_link l WHERE l.organization_id = $1`, organizationID)
}

// entitlementLinkEntries counts the ENTITLEMENT_LINK entries of every Feature
// of the default organization.
func entitlementLinkEntries(t *testing.T) int {
	t.Helper()
	var count int
	require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
		`SELECT count(*) FROM feature_history WHERE organization_id = $1 AND kind = 'ENTITLEMENT_LINK'`,
		testDb.DefaultData.OrganizationID).Scan(&count))
	return count
}

// decodeEntitlementLink reads a link answered with 200.
func decodeEntitlementLink(t *testing.T, response *http.Response) schema.FeatureEntitlementLink {
	t.Helper()
	return commonfixture.AssertJSONResponse[schema.FeatureEntitlementLink](t, response, http.StatusOK)
}

// storedEntitlement is the stored row of an entitlement of the default
// organization, as JSON, for the assertions that a link left it as it was.
func storedEntitlement(t *testing.T, slug string) string {
	t.Helper()
	return commonfixture.RowSnapshot(t, testServer.Dependencies.DB,
		`SELECT to_jsonb(e) FROM entitlement e WHERE e.organization_id = $1 AND e.slug = $2`, testDb.DefaultData.OrganizationID, slug)
}
