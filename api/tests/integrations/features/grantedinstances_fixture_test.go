package features_test

import (
	"fmt"
	"net/http"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/config"
	"github.com/kaitencloud/kaiten/api/tests"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

// What a Feature's archiving counts is the Instances granted a linked
// entitlement. The suites of the licenses, the add-ons and the instances
// modules own those routes: these helpers only reach them to put an Instance in
// the state a test describes, through the routes themselves, and write the one
// row (a voucher boost) that no route can write without a licence grant.

// grants numbers what the helpers create, so that one test can make several
// customers, licenses and instances.
var grants atomic.Int64

// anyBody is an answer read as the members a test needs.
type anyBody = map[string]any

// theCustomer creates a customer through the API of an organization's server.
func theCustomer(t *testing.T, server *tests.TestServer) string {
	t.Helper()
	body := commonfixture.AssertJSONResponse[anyBody](t, callOn(t, server, http.MethodPost, "/customers",
		anyBody{"name": fmt.Sprintf("Customer %d", grants.Add(1))}), http.StatusCreated)
	return body["id"].(string)
}

// licenseIn creates a license version through the API, in the state asked for
// (DRAFT, PUBLISHED, or ARCHIVED, which the API reaches by archiving a
// published one), and returns its id and slug.
func licenseIn(t *testing.T, server *tests.TestServer, state string) (id, slug string) {
	t.Helper()
	created := state
	if state == "ARCHIVED" {
		created = "PUBLISHED"
	}
	body := commonfixture.AssertJSONResponse[anyBody](t, callOn(t, server, http.MethodPost, "/licenses", anyBody{
		"name": fmt.Sprintf("Plan %d", grants.Add(1)), "description": "A license", "type": "DEVELOPMENT",
		"isDefault": false, "lifecycleState": created,
	}), http.StatusCreated)
	slug = body["slug"].(string)
	if state == "ARCHIVED" {
		require.Less(t, callOn(t, server, http.MethodPost, "/licenses/"+slug+"/archive", nil).StatusCode, 300)
	}
	return body["id"].(string), slug
}

// grantedBy has a license grant an entitlement with the value given, an
// overage percent for a number, or none (nil).
func grantedBy(t *testing.T, server *tests.TestServer, licenseSlug, entitlementSlug string, value anyBody, overagePercent *int) {
	t.Helper()
	body := anyBody{"entitlementSlug": entitlementSlug, "value": value}
	if overagePercent != nil {
		body["limitCapExceededOveragePercent"] = *overagePercent
	}
	require.Equal(t, http.StatusNoContent, callOn(t, server, http.MethodPost, "/licenses/"+licenseSlug+"/entitlements", body).StatusCode)
}

func boolean(value bool) anyBody { return anyBody{"type": "boolean", "value": value} }
func number(value int) anyBody   { return anyBody{"type": "number", "value": value} }
func settings() anyBody {
	return anyBody{"type": "object", "value": anyBody{"region": "eu"}}
}

// instanceOn creates an Instance of a customer on a license, through the API,
// and returns its id and slug.
func instanceOn(t *testing.T, server *tests.TestServer, customerID, licenseID string) (id uuid.UUID, slug string) {
	t.Helper()
	body := commonfixture.AssertJSONResponse[anyBody](t, callOn(t, server, http.MethodPost, "/instances", anyBody{
		"name": fmt.Sprintf("Instance %d", grants.Add(1)), "description": "An instance", "customerId": customerID, "licenseId": licenseID,
		"startLicenseDate": time.Now().UTC().Add(-24 * time.Hour), "endLicenseDate": time.Now().UTC().AddDate(1, 0, 0),
		"metadata": anyBody{},
	}), http.StatusCreated)
	return uuid.MustParse(body["id"].(string)), body["slug"].(string)
}

// newGrantedInstance puts one Instance of the default organization on a new
// published license that grants each entitlement of grants (slug to value),
// and returns the Instance's id and slug and the license's slug.
func newGrantedInstance(t *testing.T, granted map[string]anyBody) (id uuid.UUID, slug, licenseSlug string) {
	t.Helper()
	licenseID, licenseSlug := licenseIn(t, testServer, "PUBLISHED")
	for entitlement, value := range granted {
		grantedBy(t, testServer, licenseSlug, entitlement, value, nil)
	}
	id, slug = instanceOn(t, testServer, theCustomer(t, testServer), licenseID)
	return id, slug, licenseSlug
}

// billingServer is a server of the default organization with billing on, which
// is what the add-ons' routes are offered under: the suite's own server runs
// with it off.
func billingServer(t *testing.T) *tests.TestServer {
	t.Helper()
	server := tests.NewTestServer(testDb, tests.TestServerOptions{
		ConfigOverride: func(cfg *config.Config) {
			cfg.Billing.Enabled = true
			// Nothing here bills: the jobs would only race the test.
			cfg.Billing.PeriodClose.Interval = -1
			cfg.Billing.Push.Interval = -1
		},
	})
	t.Cleanup(func() { require.NoError(t, server.Close()) })
	return server
}

// grantedAnAddon attaches to an Instance an add-on that grants a number, which
// the Instance's license does not grant: the add-on is compatible with the
// license's family, free, and published.
func grantedAnAddon(t *testing.T, instanceSlug, licenseSlug, entitlementSlug string, limit int) {
	t.Helper()
	server := billingServer(t)
	call := func(t *testing.T, method, path string, body any) *http.Response {
		t.Helper()
		return callOn(t, server, method, path, body)
	}
	addon := commonfixture.AssertJSONResponse[anyBody](t, call(t, http.MethodPost, "/addons", anyBody{
		"name": fmt.Sprintf("Add-on %d", grants.Add(1)), "description": "An add-on", "pricingType": "FREE",
	}), http.StatusCreated)
	addonSlug := addon["slug"].(string)
	commonfixture.AssertJSONResponse[anyBody](t, call(t, http.MethodPost, "/addons/"+addonSlug+"/entitlements", anyBody{
		"entitlementSlug": entitlementSlug, "value": number(limit), "overrideBehavior": "ADD",
	}), http.StatusCreated)
	require.Equal(t, http.StatusNoContent, call(t, http.MethodPut,
		"/addons/"+addonSlug+"/compatible-license-families/"+licenseSlug, nil).StatusCode)
	commonfixture.AssertJSONResponse[anyBody](t, call(t, http.MethodPost, "/instances/"+instanceSlug+"/addons",
		anyBody{"addonSlug": addonSlug, "quantity": 1}), http.StatusCreated)
}

// grantedAnException gives an Instance an entitlement exception, the last layer
// of what it is entitled to.
func grantedAnException(t *testing.T, instanceSlug string, body anyBody) {
	t.Helper()
	body["reason"] = "A test"
	commonfixture.AssertJSONResponse[anyBody](t, call(t, http.MethodPost, "/instances/"+instanceSlug+"/entitlement-exceptions", body), http.StatusCreated)
}

// boostedAlone writes an ACTIVE voucher boost of an entitlement on an Instance,
// as a redemption would. The route refuses a boost the Instance has nothing to
// apply to, so a boost alone, which the view gives no row, is written as rows.
func boostedAlone(t *testing.T, instanceID, entitlementID uuid.UUID) {
	t.Helper()
	var voucherID uuid.UUID
	require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
		`INSERT INTO voucher (organization_id, code, name, voucher_type, duration, created_by_id, updated_by_id)
		 VALUES ($1, 'BOOST-ALONE-2026', 'Boost', 'ENTITLEMENT_BOOST', 'FOREVER', $2, $2) RETURNING id`,
		testDb.DefaultData.OrganizationID, testDb.DefaultData.UserID).Scan(&voucherID))
	_, err := testServer.Dependencies.DB.Exec(t.Context(),
		`INSERT INTO voucher_entitlement_grant (organization_id, voucher_id, entitlement_id, modifier_type)
		 VALUES ($1, $2, $3, 'UNLIMITED')`, testDb.DefaultData.OrganizationID, voucherID, entitlementID)
	require.NoError(t, err)
	_, err = testServer.Dependencies.DB.Exec(t.Context(),
		`INSERT INTO instance_voucher (organization_id, instance_id, voucher_id, redeemed_at, redeemed_by_id, effective_starts_at)
		 VALUES ($1, $2, $3, now() - interval '1 hour', $4, now() - interval '1 hour')`,
		testDb.DefaultData.OrganizationID, instanceID, voucherID, testDb.DefaultData.UserID)
	require.NoError(t, err)
}

// effectiveRows counts the rows the effective view has for an Instance and an
// entitlement: what "granted" starts from.
func effectiveRows(t *testing.T, instanceID, entitlementID uuid.UUID) int {
	t.Helper()
	var count int
	require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
		`SELECT count(*) FROM instance_effective_entitlement WHERE instance_id = $1 AND entitlement_id = $2`,
		instanceID, entitlementID).Scan(&count))
	return count
}
