package kbkbootstrap

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"
	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// TestMain silences the progress logging Configure emits. It is there for an
// operator watching a bootstrap Job, and it drowns a test run.
func TestMain(m *testing.M) {
	slog.SetDefault(slog.New(slog.DiscardHandler))
	os.Exit(m.Run())
}

// platformOrganizationID stands in for the Clerk-backed organization the bootstrap
// command passes in. Its value is arbitrary; that it reaches the is-kaiten targeting
// rule and the vendor's instance slug unchanged is not.
const testPlatformOrganizationID = "8f1f2b0e-2f7a-4a7d-9a1f-2c3d4e5f6a7b"

type recordedRequest struct {
	method string
	path   string
	query  string
	body   map[string]any
}

// coreFake is Kaiten's Core API, in memory, holding the rows Configure reads and
// converges: groups, entitlements, licences and their grants, customers, instances.
//
// It enforces the rules of Core's that the convergence depends on, and no others:
// a slug is unique per collection (409), an entitlement a licence grants cannot be
// deleted (409), an entitlement's reset window cannot be changed by an update (422),
// and a grant names an entitlement that exists (404). Bodies are otherwise stored as
// sent -- sdk-go's own tests pin them against the published spec.
type coreFake struct {
	mu       sync.Mutex
	requests []recordedRequest

	groups       *table
	entitlements *table
	licenses     *table
	customers    *table
	instances    *table
	zones        *table
	flags        *table

	// grants is licence slug, then entitlement slug, then the grant row.
	grants map[string]*table

	prices        map[string][]map[string]any
	subscriptions map[string]map[string]any

	// failRoute answers "METHOD /path" with failStatus, so a test can fail exactly
	// one step and assert what ran around it.
	failRoute  string
	failStatus int
	failCode   string

	ids int
}

// table is one collection, in insertion order, the order Core lists it in.
type table struct {
	order []string
	rows  map[string]map[string]any
}

func newTable() *table { return &table{rows: map[string]map[string]any{}} }

func (t *table) put(slug string, row map[string]any) {
	if _, ok := t.rows[slug]; !ok {
		t.order = append(t.order, slug)
	}
	t.rows[slug] = row
}

func (t *table) remove(slug string) {
	delete(t.rows, slug)
	t.order = slices.DeleteFunc(t.order, func(held string) bool { return held == slug })
}

func (t *table) list() []map[string]any {
	rows := make([]map[string]any, 0, len(t.order))
	for _, slug := range t.order {
		rows = append(rows, t.rows[slug])
	}

	return rows
}

func (t *table) slugs() []string { return append([]string(nil), t.order...) }

func newCoreFake() *coreFake {
	return &coreFake{
		groups:        newTable(),
		entitlements:  newTable(),
		licenses:      newTable(),
		customers:     newTable(),
		instances:     newTable(),
		zones:         newTable(),
		flags:         newTable(),
		grants:        map[string]*table{},
		prices:        map[string][]map[string]any{},
		subscriptions: map[string]map[string]any{},
	}
}

func (f *coreFake) nextID(kind string) string {
	f.ids++

	return fmt.Sprintf("%s-%d", kind, f.ids)
}

func (f *coreFake) grantsOf(licenseSlug string) *table {
	if f.grants[licenseSlug] == nil {
		f.grants[licenseSlug] = newTable()
	}

	return f.grants[licenseSlug]
}

func (f *coreFake) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()

	body := map[string]any{}
	_ = json.NewDecoder(r.Body).Decode(&body)
	f.requests = append(f.requests, recordedRequest{method: r.Method, path: r.URL.Path, query: r.URL.RawQuery, body: body})

	w.Header().Set("Content-Type", "application/json")
	if f.failRoute != "" && f.failRoute == r.Method+" "+r.URL.Path {
		f.write(w, f.failStatus, map[string]any{"status": f.failStatus, "code": f.failCode})

		return
	}

	if r.Method == http.MethodGet && r.URL.Path == "/instances" && r.URL.Query().Get("include_deleted") == "true" {
		f.write(w, http.StatusOK, page(f.instances.list()))
		return
	}

	parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
	status, payload := f.route(r.Method, parts, body)
	f.write(w, status, payload)
}

func (f *coreFake) write(w http.ResponseWriter, status int, payload any) {
	w.WriteHeader(status)
	if status == http.StatusNoContent {
		return
	}
	if payload == nil {
		payload = map[string]any{"status": status}
	}
	_ = json.NewEncoder(w).Encode(payload)
}

func page(rows []map[string]any) map[string]any {
	return map[string]any{"items": rows, "hasMore": false}
}

func (f *coreFake) route(method string, parts []string, body map[string]any) (int, any) {
	slug, _ := body["slug"].(string)

	switch {
	case method == http.MethodPost && len(parts) == 1:
		return f.create(parts[0], slug, body)

	case method == http.MethodGet && len(parts) == 1:
		switch parts[0] {
		case "entitlement-groups":
			return http.StatusOK, page(f.groups.list())
		case "entitlements":
			return http.StatusOK, page(f.entitlementRows())
		case "licenses":
			return http.StatusOK, page(f.licenseRows())
		case "license-families":
			return http.StatusOK, page(f.familyRows())
		case "instances":
			// A soft-deleted instance is left out of the list, and still holds
			// its licence -- the case the licence delete's 409 is for.
			live := []map[string]any{}
			for _, instance := range f.instances.list() {
				if instance["deleted"] != true {
					live = append(live, instance)
				}
			}

			return http.StatusOK, page(live)
		}

	case method == http.MethodGet && len(parts) == 3 && parts[0] == "licenses" && parts[2] == "prices":
		prices := f.prices[parts[1]]
		if prices == nil {
			prices = []map[string]any{}
		}
		return http.StatusOK, prices

	case method == http.MethodGet && len(parts) == 3 && parts[0] == "instances" && parts[2] == "billing":
		if billing := f.subscriptions[parts[1]]; billing != nil {
			return http.StatusOK, billing
		}
		return http.StatusNotFound, map[string]any{"code": "GetInstanceBilling.NotFound"}

	case method == http.MethodGet && len(parts) == 2:
		if row := f.tableFor(parts[0]).rows[parts[1]]; row != nil {
			if parts[0] == "licenses" {
				return http.StatusOK, licenseView(row)
			}

			return http.StatusOK, row
		}

		return http.StatusNotFound, nil

	case method == http.MethodPut && len(parts) == 2 && parts[0] == "entitlement-groups":
		if f.groups.rows[parts[1]] == nil {
			return http.StatusNotFound, nil
		}
		f.groups.put(parts[1], body)

		return http.StatusNoContent, nil

	case method == http.MethodPut && len(parts) == 2 && parts[0] == "entitlements":
		held := f.entitlements.rows[parts[1]]
		if held == nil {
			return http.StatusNotFound, nil
		}
		if held["resetPeriod"] != body["resetPeriod"] || held["resetAnchor"] != body["resetAnchor"] {
			return http.StatusUnprocessableEntity, map[string]any{"detail": "resetPeriod is immutable"}
		}
		body["id"] = held["id"]
		f.entitlements.put(parts[1], body)

		return http.StatusNoContent, nil

	case method == http.MethodPut && len(parts) == 2 && parts[0] == "instances":
		held := f.instances.rows[parts[1]]
		if held == nil || held["deleted"] == true {
			return http.StatusNotFound, nil
		}
		body["id"] = held["id"]
		f.instances.put(parts[1], body)

		return http.StatusNoContent, nil

	case method == http.MethodDelete && len(parts) == 2 && parts[0] == "entitlement-groups":
		if f.groups.rows[parts[1]] == nil {
			return http.StatusNotFound, nil
		}
		f.groups.remove(parts[1])

		return http.StatusNoContent, nil

	case method == http.MethodDelete && len(parts) == 2 && parts[0] == "entitlements":
		if f.entitlements.rows[parts[1]] == nil {
			return http.StatusNotFound, nil
		}
		for _, granted := range f.grants {
			if granted.rows[parts[1]] != nil {
				return http.StatusConflict, map[string]any{"code": "DeleteEntitlement.InUseConflict"}
			}
		}
		f.entitlements.remove(parts[1])

		return http.StatusNoContent, nil

	case method == http.MethodDelete && len(parts) == 2 && parts[0] == "licenses":
		license := f.licenses.rows[parts[1]]
		if license == nil {
			return http.StatusNotFound, nil
		}
		// license_entitlement and instance both reference a licence ON DELETE
		// RESTRICT.
		if len(f.grantsOf(parts[1]).order) > 0 {
			return http.StatusConflict, map[string]any{"code": "DeleteLicense.InUseConflict"}
		}
		for _, instance := range f.instances.list() {
			if instance["licenseId"] == license["id"] {
				return http.StatusConflict, map[string]any{"code": "DeleteLicense.InUseConflict"}
			}
		}
		f.licenses.remove(parts[1])
		delete(f.grants, parts[1])

		return http.StatusNoContent, nil

	case len(parts) >= 3 && parts[0] == "licenses" && parts[2] == "entitlements":
		return f.grant(method, parts, body)

	case method == http.MethodPatch:
		return http.StatusNoContent, nil
	}

	return http.StatusNotFound, nil
}

func (f *coreFake) tableFor(collection string) *table {
	switch collection {
	case "entitlement-groups":
		return f.groups
	case "entitlements":
		return f.entitlements
	case "licenses":
		return f.licenses
	case "customers":
		return f.customers
	case "instances":
		return f.instances
	case "deployment-zones":
		return f.zones
	case "feature-flags":
		return f.flags
	}

	return newTable()
}

func (f *coreFake) create(collection, slug string, body map[string]any) (int, any) {
	rows := f.tableFor(collection)
	if rows.rows[slug] != nil {
		return http.StatusConflict, nil
	}

	// A licence created without a family opens one under its own slug, and a
	// family outlives a deleted version while another version is left in it.
	if collection == "licenses" {
		for _, held := range f.licenses.list() {
			if familyOf(held) == slug {
				return http.StatusConflict, map[string]any{"code": "CreateLicense.SlugConflict"}
			}
		}
		if family, _ := body["familySlug"].(string); family == "" {
			body["familySlug"] = slug
		}
	}

	if collection == "entitlements" {
		for _, group := range asStrings(body["groupSlugs"]) {
			if f.groups.rows[group] == nil {
				return http.StatusNotFound, map[string]any{"detail": "group " + group + " does not exist"}
			}
		}
	}

	body["id"] = f.nextID(collection)
	rows.put(slug, body)

	if collection == "licenses" {
		return http.StatusCreated, licenseView(body)
	}

	return http.StatusCreated, body
}

// licenseView is a licence row as Core answers it: familySlug is write-only on
// create and never returned, so the family is named by familyId alone. The rows
// keep their family slug, which is how the fake knows the family; nothing that
// reaches the bootstrap carries it.
func licenseView(row map[string]any) map[string]any {
	view := make(map[string]any, len(row)+1)
	for key, value := range row {
		view[key] = value
	}
	delete(view, "familySlug")
	view["familyId"] = familyID(familyOf(row))
	if view["lifecycleState"] == nil {
		view["lifecycleState"] = "PUBLISHED"
	}

	return view
}

func familyID(slug string) string { return "family-" + slug }

func (f *coreFake) licenseRows() []map[string]any {
	rows := []map[string]any{}
	for _, row := range f.licenses.list() {
		rows = append(rows, licenseView(row))
	}

	return rows
}

// familyRows is GET /license-families: one row per family a licence is a version
// of, in the order its first version was listed.
func (f *coreFake) familyRows() []map[string]any {
	rows := []map[string]any{}
	count := map[string]int{}
	order := []string{}
	for _, row := range f.licenses.list() {
		family := familyOf(row)
		if count[family] == 0 {
			order = append(order, family)
		}
		count[family]++
	}
	for _, family := range order {
		var current map[string]any
		for _, row := range f.licenses.list() {
			if familyOf(row) != family || (row["lifecycleState"] != nil && row["lifecycleState"] != "PUBLISHED") {
				continue
			}
			if current == nil || current["isDefault"] != true || row["isDefault"] == true {
				current = licenseView(row)
			}
		}
		rows = append(rows, map[string]any{"id": familyID(family), "slug": family, "versionCount": count[family], "currentVersion": current})
	}

	return rows
}

// familyOf is the family a licence row is a version of: its own slug for a row
// seeded without one, which is what Core gives a licence created without a family.
func familyOf(license map[string]any) string {
	if family, ok := license["familySlug"].(string); ok && family != "" {
		return family
	}
	slug, _ := license["slug"].(string)

	return slug
}

// entitlementRows is the list as Core answers it: each row naming its groups, and
// only the ones that still exist -- membership goes with a deleted group.
func (f *coreFake) entitlementRows() []map[string]any {
	rows := []map[string]any{}
	for _, row := range f.entitlements.list() {
		listed := map[string]any{}
		for key, value := range row {
			listed[key] = value
		}

		summaries := []map[string]any{}
		for _, group := range asStrings(row["groupSlugs"]) {
			if f.groups.rows[group] != nil {
				summaries = append(summaries, map[string]any{"id": group, "name": group, "slug": group})
			}
		}
		listed["entitlementGroups"] = summaries
		delete(listed, "groupSlugs")

		rows = append(rows, listed)
	}

	return rows
}

func (f *coreFake) grant(method string, parts []string, body map[string]any) (int, any) {
	licenseSlug := parts[1]
	if f.licenses.rows[licenseSlug] == nil {
		return http.StatusNotFound, nil
	}
	granted := f.grantsOf(licenseSlug)
	if (method == http.MethodPost || method == http.MethodPut) && f.versionIsBilled(licenseSlug) {
		return http.StatusConflict, map[string]any{"code": "Grant.BillingActive"}
	}

	switch {
	case method == http.MethodGet && len(parts) == 3:
		return http.StatusOK, page(granted.list())
	case method == http.MethodPost && len(parts) == 3:
		entitlementSlug, _ := body["entitlementSlug"].(string)
		if f.entitlements.rows[entitlementSlug] == nil {
			return http.StatusNotFound, nil
		}
		if granted.rows[entitlementSlug] != nil {
			return http.StatusConflict, nil
		}
		granted.put(entitlementSlug, map[string]any{"entitlementSlug": entitlementSlug, "value": body["value"]})

		return http.StatusCreated, granted.rows[entitlementSlug]
	case method == http.MethodPut && len(parts) == 4:
		if granted.rows[parts[3]] == nil {
			return http.StatusNotFound, nil
		}
		granted.put(parts[3], map[string]any{"entitlementSlug": parts[3], "value": body["value"]})

		return http.StatusNoContent, nil
	case method == http.MethodDelete && len(parts) == 4:
		if granted.rows[parts[3]] == nil {
			return http.StatusNotFound, nil
		}
		granted.remove(parts[3])

		return http.StatusNoContent, nil
	}

	return http.StatusNotFound, nil
}

func asStrings(value any) []string {
	items, _ := value.([]any)
	slugs := make([]string, 0, len(items))
	for _, item := range items {
		if s, ok := item.(string); ok {
			slugs = append(slugs, s)
		}
	}

	return slugs
}

// writes is every request that changed something, as "METHOD /path".
func (f *coreFake) writes() []string {
	f.mu.Lock()
	defer f.mu.Unlock()

	writes := []string{}
	for _, request := range f.requests {
		if request.method != http.MethodGet {
			writes = append(writes, request.method+" "+request.path)
		}
	}

	return writes
}

func (f *coreFake) bodiesFor(method, path string) []map[string]any {
	f.mu.Lock()
	defer f.mu.Unlock()

	bodies := []map[string]any{}
	for _, request := range f.requests {
		if request.method == method && request.path == path {
			bodies = append(bodies, request.body)
		}
	}

	return bodies
}

func (f *coreFake) reset() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.requests = nil
}

func startCoreFake(t *testing.T, fake *coreFake) *sdk.Client {
	t.Helper()

	server := httptest.NewServer(fake)
	t.Cleanup(server.Close)

	// The server's own client, not the SDK's default one on http.DefaultTransport:
	// another parallel test's server.Close() calls CloseIdleConnections on the
	// default transport, which breaks this test's connection mid-request
	// ("transport connection broken: http: CloseIdleConnections called").
	client, err := sdk.NewClient(server.URL, sdk.WithBearerToken("ksh_test"), sdk.WithHTTPClient(server.Client()))
	require.NoError(t, err)

	return client
}

func configure(t *testing.T, client *sdk.Client) {
	t.Helper()
	require.NoError(t, Configure(t.Context(), client, uuid.MustParse(testPlatformOrganizationID), testZones()))
}

func catalogSlugs() []string {
	slugs := []string{}
	for _, entitlement := range Catalog() {
		slugs = append(slugs, entitlement.Slug)
	}

	return slugs
}

func bootstrapGrantSlugs() []string {
	slugs := []string{}
	for _, entitlement := range Catalog() {
		if entitlement.Slug != VouchersSlug && entitlement.Slug != AddonsSlug {
			slugs = append(slugs, entitlement.Slug)
		}
	}
	return slugs
}

func groupSlugs() []string {
	slugs := []string{}
	for _, group := range Groups() {
		slugs = append(slugs, group.Slug)
	}

	return slugs
}

// seedThirdRevision puts a deployment in front of Configure as the previous catalog
// left it: its three groups, a quota that survives, a read counter that does not, a
// lifetime counter that became monthly, a connector capability, the Beta Tester
// licence granting them, and a licence an operator made in the console.
func seedThirdRevision(f *coreFake) {
	for _, group := range []string{"platform", "licensing-access", "observability"} {
		f.groups.put(group, map[string]any{"slug": group, "name": group, "description": group})
	}

	entitlement := func(slug, kind, group string, extra map[string]any) {
		row := map[string]any{
			"id": "old-" + slug, "slug": slug, "name": slug, "description": slug,
			"type": kind, "groupSlugs": []any{group},
		}
		if kind == "NUMBER" {
			row["aggregationMethod"] = "SUM"
		}
		for key, value := range extra {
			row[key] = value
		}
		f.entitlements.put(slug, row)
	}
	entitlement(CustomerSlug, "NUMBER", "platform", map[string]any{"userFacing": true, "displayOrder": float64(10)})
	entitlement("customers-read", "NUMBER", "observability", nil)
	entitlement(FeatureFlagEvaluatedSlug, "NUMBER", "observability", nil)
	entitlement("connector-attio", "BOOLEAN", "licensing-access", nil)
	// The BOOLEAN the webhook routes used to be gated on, under the slug the
	// NUMBER quota now has.
	entitlement(WebhookSlug, "BOOLEAN", "licensing-access", nil)

	number := map[string]any{"type": "number", "value": unlimitedThreshold}
	for _, license := range []string{BetaTesterLicenseSlug, "acme-custom"} {
		f.licenses.put(license, map[string]any{"id": "license-" + license, "slug": license, "name": license, "type": "COMMUNITY"})
		for _, slug := range []string{CustomerSlug, "customers-read", FeatureFlagEvaluatedSlug} {
			f.grantsOf(license).put(slug, map[string]any{"entitlementSlug": slug, "value": number})
		}
	}
	f.grantsOf(BetaTesterLicenseSlug).put("connector-attio", map[string]any{
		"entitlementSlug": "connector-attio", "value": map[string]any{"type": "boolean", "value": true},
	})
	// A beta tester's instance on the old Beta Tester row, the Kaiten organization
	// registered on it by hand, and a customer someone put on a Kaiten licence.
	f.instances.put("sandbox-instance", map[string]any{
		"id": "instance-sandbox", "slug": "sandbox-instance", "name": "Sandbox", "customerId": "customer-sandbox",
		"licenseId": "license-" + BetaTesterLicenseSlug,
	})
	f.instances.put(testPlatformOrganizationID, map[string]any{
		"id": "instance-kaiten", "slug": testPlatformOrganizationID, "name": "Kaiten", "customerId": "customer-kaiten",
		"licenseId": "license-" + BetaTesterLicenseSlug,
	})
	f.customers.put(platformCustomerSlug, map[string]any{"id": "customer-kaiten", "slug": platformCustomerSlug})
	f.licenses.put(KaitenLicenseSlug, map[string]any{"id": "license-old-kaiten", "slug": KaitenLicenseSlug, "name": "Kaiten", "type": "COMMUNITY"})
	f.instances.put("intruder-instance", map[string]any{
		"id": "instance-intruder", "slug": "intruder-instance", "name": "Intruder", "customerId": "customer-intruder",
		"licenseId": "license-old-kaiten",
	})
	f.grantsOf(BetaTesterLicenseSlug).put(WebhookSlug, map[string]any{
		"entitlementSlug": WebhookSlug, "value": map[string]any{"type": "boolean", "value": true},
	})
	// A customer's own licence, which an instance holds, and a retired tier nobody
	// holds any more.
	f.instances.put("acme-instance", map[string]any{
		"id": "instance-acme", "slug": "acme-instance", "name": "Acme prod", "customerId": "customer-acme",
		"licenseId": "license-acme-custom", "metadata": map[string]any{"region": "eu"},
	})
	f.grantsOf("acme-custom").put(WebhookSlug, map[string]any{
		"entitlementSlug": WebhookSlug, "value": map[string]any{"type": "boolean", "value": true},
	})
	// Two licences only soft-deleted instances still reference: they cannot be
	// moved or deleted, so they are where a recreate's carried grants stay.
	for license, webhooks := range map[string]bool{"archived-hooks": true, "archived-no-hooks": false} {
		f.licenses.put(license, map[string]any{"id": "license-" + license, "slug": license, "name": license, "type": "PAID"})
		f.instances.put(license+"-instance", map[string]any{"id": "instance-" + license, "slug": license + "-instance", "licenseId": "license-" + license, "deleted": true})
		f.grantsOf(license).put(WebhookSlug, map[string]any{
			"entitlementSlug": WebhookSlug, "value": map[string]any{"type": "boolean", "value": webhooks},
		})
		f.grantsOf(license).put(FeatureFlagEvaluatedSlug, map[string]any{"entitlementSlug": FeatureFlagEvaluatedSlug, "value": number})
	}
	f.licenses.put("legacy-pro", map[string]any{"id": "license-legacy-pro", "slug": "legacy-pro", "name": "Legacy Pro", "type": "PAID"})
	f.grantsOf("legacy-pro").put(CustomerSlug, map[string]any{"entitlementSlug": CustomerSlug, "value": number})
	// The commercial licence an operator gave a real limit.
	f.grantsOf("acme-custom").put(CustomerSlug, map[string]any{
		"entitlementSlug": CustomerSlug, "value": map[string]any{"type": "number", "value": float64(25)},
	})
}

func TestConfigureBuildsTheCatalogInAnEmptyDeployment(t *testing.T) {
	t.Parallel()

	fake := newCoreFake()
	configure(t, startCoreFake(t, fake))

	assert.Equal(t, catalogSlugs(), fake.entitlements.slugs())
	assert.Equal(t, groupSlugs(), fake.groups.slugs())

	for _, license := range Licenses() {
		require.NotNil(t, fake.licenses.rows[license.Slug], "license %q was not created", license.Slug)
		assert.Equal(t, bootstrapGrantSlugs(), fake.grantsOf(license.Slug).slugs(), "license %q does not grant the whole catalog", license.Slug)
	}
	assert.ElementsMatch(t,
		[]string{IsKaitenFlagSlug, DemoSandboxFlagSlug, PlanBillingFlagSlug, AiCreditsFlagSlug, BetaFeaturesFlagSlug},
		fake.flags.slugs())
}

// The order Core's references impose: a group before an entitlement naming it, an
// entitlement before a grant attaching it, a licence before the instance issued it.
func TestConfigureWritesInDependencyOrder(t *testing.T) {
	t.Parallel()

	fake := newCoreFake()
	configure(t, startCoreFake(t, fake))

	writes := fake.writes()
	first := func(prefix string) int {
		return slices.IndexFunc(writes, func(write string) bool { return strings.HasPrefix(write, prefix) })
	}
	lastGroup := -1
	for index, write := range writes {
		if write == "POST /entitlement-groups" {
			lastGroup = index
		}
	}

	assert.Less(t, lastGroup, first("POST /entitlements"))
	assert.Less(t, first("POST /entitlements"), first("POST /licenses/"))
	assert.Less(t, first("POST /licenses/"+KaitenLicenseSlug+"/entitlements"), first("POST /instances"))
	assert.Less(t, first("POST /feature-flags"), first("POST /instances"))
}

// A re-run against a deployment that already matches is how every release, and every
// added fleet, runs bootstrap: it must not rewrite a single entitlement, group or
// grant -- an update would be noise in the audit trail, and a recreate would cost the
// usage counted so far.
func TestConfigureChangesNothingInAConvergedDeployment(t *testing.T) {
	t.Parallel()

	fake := newCoreFake()
	client := startCoreFake(t, fake)
	configure(t, client)
	fake.reset()

	configure(t, client)

	for _, write := range fake.writes() {
		assert.False(t,
			strings.HasPrefix(write, "PUT ") || strings.HasPrefix(write, "DELETE ") ||
				strings.HasPrefix(write, "POST /entitlement") || strings.Contains(write, "/entitlements"),
			"a converged deployment was written to: %s", write)
	}
}

func TestConfigureReplacesThePreviousCatalog(t *testing.T) {
	t.Parallel()

	fake := newCoreFake()
	seedThirdRevision(fake)
	configure(t, startCoreFake(t, fake))

	t.Run("only the catalog's entitlements and groups are left", func(t *testing.T) {
		assert.ElementsMatch(t, catalogSlugs(), fake.entitlements.slugs())
		assert.ElementsMatch(t, groupSlugs(), fake.groups.slugs())
	})

	t.Run("an entitlement the catalog keeps is updated in place, not recreated", func(t *testing.T) {
		held := fake.entitlements.rows[CustomerSlug]
		assert.Equal(t, "old-"+CustomerSlug, held["id"], "recreating it would have cost its usage")
		assert.Equal(t, []any{GroupQuotasSlug}, held["groupSlugs"])
		assert.Equal(t, "Managed customers", held["name"])
	})

	t.Run("an entitlement whose window changed is recreated", func(t *testing.T) {
		held := fake.entitlements.rows[FeatureFlagEvaluatedSlug]
		assert.NotEqual(t, "old-"+FeatureFlagEvaluatedSlug, held["id"])
		assert.Equal(t, "MONTH", held["resetPeriod"])
		assert.Equal(t, "CALENDAR", held["resetAnchor"])
	})

	// A licence in a family of its own is not the bootstrap's: a plan the vendor
	// sells, a customer's own licence, anything made in the console.
	t.Run("a licence outside the declared families is kept", func(t *testing.T) {
		for _, license := range []string{"acme-custom", "legacy-pro"} {
			assert.NotNil(t, fake.licenses.rows[license], "%q was deleted", license)
		}
		assert.Equal(t, map[string]any{"type": "number", "value": float64(25)},
			fake.grantsOf("acme-custom").rows[CustomerSlug]["value"], "its real limit was overwritten")
	})

	t.Run("and the instances on it stay on it, unchanged", func(t *testing.T) {
		kept := fake.instances.rows["acme-instance"]
		assert.Equal(t, "license-acme-custom", kept["licenseId"])
		assert.Equal(t, "Acme prod", kept["name"])
		assert.Equal(t, "customer-acme", kept["customerId"])
		assert.Equal(t, map[string]any{"region": "eu"}, kept["metadata"])
	})

	// It cannot be deleted while an instance references it, and nothing serves that
	// instance: it keeps the hidden counters, so even a restored instance could not
	// fail a gated create closed on them.
	t.Run("a licence only a deleted instance references is kept, with the hidden counters", func(t *testing.T) {
		for _, license := range []string{"archived-hooks", "archived-no-hooks"} {
			require.NotNil(t, fake.licenses.rows[license], "%q was deleted from under an instance", license)
			for _, entitlement := range Catalog() {
				if !entitlement.IsUserFacing {
					assert.Contains(t, fake.grantsOf(license).slugs(), entitlement.Slug, "hidden counter %q on %q", entitlement.Slug, license)
				}
			}
		}
	})

	t.Run("the BOOLEAN webhooks gate is recreated as the monthly events quota", func(t *testing.T) {
		held := fake.entitlements.rows[WebhookSlug]
		assert.Equal(t, "NUMBER", held["type"])
		assert.Equal(t, "MONTH", held["resetPeriod"])
		assert.Equal(t, "CALENDAR", held["resetAnchor"])
		assert.NotEqual(t, "old-"+WebhookSlug, held["id"])
		assert.Equal(t, map[string]any{"type": "number", "value": unlimitedThreshold},
			fake.grantsOf(BetaTesterLicenseSlug).rows[WebhookSlug]["value"])
	})

	// What a recreate must not do is change who has the entitlement: a customer's
	// licence that granted webhooks still does, and one that refused them still does.
	// Existing version identity and display choices survive catalog convergence.
	t.Run("a declared licence keeps its identity and display choices", func(t *testing.T) {
		beta := fake.licenses.rows[BetaTesterLicenseSlug]
		assert.Equal(t, "license-"+BetaTesterLicenseSlug, beta["id"], "the historical identity was replaced")
		assert.Equal(t, BetaTesterLicenseSlug, beta["name"])
		assert.Equal(t, beta["id"], fake.instances.rows["sandbox-instance"]["licenseId"])
		assert.Nil(t, fake.licenses.rows[BetaTesterLicenseSlug+"-replacing"], "the parking licence was left behind")
	})

	t.Run("only the Kaiten organization holds the Kaiten licence", func(t *testing.T) {
		kaiten := fake.licenses.rows[KaitenLicenseSlug]
		beta := fake.licenses.rows[BetaTesterLicenseSlug]
		assert.Equal(t, kaiten["id"], fake.instances.rows[testPlatformOrganizationID]["licenseId"],
			"the Kaiten organization's instance is not on the Kaiten licence")
		assert.Equal(t, beta["id"], fake.instances.rows["intruder-instance"]["licenseId"],
			"an instance that is not Kaiten's is still on the Kaiten licence")
	})

	t.Run("the declared licences grant the whole catalog", func(t *testing.T) {
		for _, license := range Licenses() {
			assert.ElementsMatch(t, bootstrapGrantSlugs(), fake.grantsOf(license.Slug).slugs(), "license %q", license.Slug)
		}
	})
}

// Capability-only convergence must not reset a negotiated existing grant.
func TestConfigureRejectsUnsupportedVendorGrantDrift(t *testing.T) {
	t.Parallel()

	fake := newCoreFake()
	client := startCoreFake(t, fake)
	configure(t, client)

	fake.grantsOf(KaitenLicenseSlug).put(CustomerSlug, map[string]any{
		"entitlementSlug": CustomerSlug, "value": map[string]any{"type": "number", "value": float64(3)},
	})
	fake.reset()

	err := Configure(t.Context(), client, uuid.MustParse(testPlatformOrganizationID), testZones())
	require.ErrorContains(t, err, "unsupported grant drift")
	assert.Empty(t, fake.writes())
	assert.Equal(t, map[string]any{"type": "number", "value": float64(3)}, fake.grantsOf(KaitenLicenseSlug).rows[CustomerSlug]["value"])
}

func TestConfigureSendsTheDefinitionEachEntryDeclares(t *testing.T) {
	t.Parallel()

	fake := newCoreFake()
	configure(t, startCoreFake(t, fake))

	bodies := fake.bodiesFor(http.MethodPost, "/entitlements")
	require.Len(t, bodies, len(Catalog()))

	for index, body := range bodies {
		entitlement := Catalog()[index]

		assert.Equal(t, entitlement.Name, body["name"])
		assert.Equal(t, entitlement.Description, body["description"])
		assert.Equal(t, []any{entitlement.GroupSlug}, body["groupSlugs"])

		if entitlement.IsConfig || entitlement.IsBoolean {
			// Core rejects an aggregation method, a unit or a window off the NUMBER family.
			want := "CONFIG"
			if entitlement.IsBoolean {
				want = "BOOLEAN"
			}
			assert.Equal(t, want, body["type"], "%q", entitlement.Slug)
			for _, field := range []string{"aggregationMethod", "unitSingular", "unitPlural", "resetPeriod", "warningThresholdPercent"} {
				assert.NotContains(t, body, field, "%q sent %s", entitlement.Slug, field)
			}
		} else {
			assert.Equal(t, "NUMBER", body["type"])
			assert.Equal(t, string(entitlement.Aggregation), body["aggregationMethod"])
			assert.Equal(t, entitlement.UnitSingular, body["unitSingular"])
			assert.Equal(t, entitlement.UnitPlural, body["unitPlural"])
		}

		if entitlement.Monthly {
			assert.Equal(t, "MONTH", body["resetPeriod"], "%q", entitlement.Slug)
			assert.Equal(t, "CALENDAR", body["resetAnchor"], "%q", entitlement.Slug)
		} else {
			assert.NotContains(t, body, "resetPeriod", "%q is a lifetime counter", entitlement.Slug)
		}

		if entitlement.WarningThresholdPercent != 0 {
			assert.InDelta(t, float64(entitlement.WarningThresholdPercent), body["warningThresholdPercent"], 0)
		} else {
			assert.NotContains(t, body, "warningThresholdPercent")
		}

		if !entitlement.IsUserFacing {
			assert.NotContains(t, body, "icon", "hidden %q sent an icon", entitlement.Slug)
			assert.NotContains(t, body, "userFacing", "hidden %q claimed to be user-facing", entitlement.Slug)
			assert.NotContains(t, body, "displayOrder", "hidden %q sent a display order", entitlement.Slug)

			continue
		}

		assert.Equal(t, entitlement.Icon, body["icon"])
		assert.Equal(t, true, body["userFacing"])
		assert.InDelta(t, float64(entitlement.DisplayOrder), body["displayOrder"], 0)
	}
}

// Metering only works on a granted entitlement, so each declared licence grants the
// whole catalog: every counter at the value it declares, every contract term as
// stated.
func TestConfigureGrantsEachDeclaredLicence(t *testing.T) {
	t.Parallel()

	fake := newCoreFake()
	configure(t, startCoreFake(t, fake))

	for _, license := range Licenses() {
		granted := fake.grantsOf(license.Slug)
		wanted, err := license.Grants(Catalog())
		require.NoError(t, err)

		for _, grant := range wanted {
			value := granted.rows[grant.EntitlementSlug]["value"]
			if grant.IsConfig {
				assert.Equal(t, "object", value.(map[string]any)["type"], "%s on %s", grant.EntitlementSlug, license.Slug)
				assert.Equal(t, normalizeJSON(grant.Config), value.(map[string]any)["value"])

				continue
			}
			if grant.IsBoolean {
				assert.Equal(t, map[string]any{"type": "boolean", "value": grant.Enabled}, value, "%s on %s", grant.EntitlementSlug, license.Slug)

				continue
			}

			assert.Equal(t, map[string]any{"type": "number", "value": grant.Threshold}, value, "%s on %s", grant.EntitlementSlug, license.Slug)
		}
	}
}

func TestConfigureCreatesTheBetaTesterLicenceAsTheDefault(t *testing.T) {
	t.Parallel()

	fake := newCoreFake()
	configure(t, startCoreFake(t, fake))

	bodies := fake.bodiesFor(http.MethodPost, "/licenses")
	require.Len(t, bodies, len(Licenses()))

	for index, body := range bodies {
		assert.Equal(t, string(Licenses()[index].Type), body["type"])
		assert.Equal(t, body["slug"] == BetaTesterLicenseSlug, body["isDefault"], "license %v", body["slug"])
		// CreateLicenseBody publishes no version: the server assigns the first one in
		// the family, and sending one is a 422.
		assert.NotContains(t, body, "version")
	}
}

// The vendor's organization is a customer of its own deployment, on the Kaiten
// licence, under the slug every entitlement read about it names.
func TestConfigureRegistersThePlatformOrganizationOnTheKaitenLicence(t *testing.T) {
	t.Parallel()

	fake := newCoreFake()
	configure(t, startCoreFake(t, fake))

	instance := fake.instances.rows[testPlatformOrganizationID]
	require.NotNil(t, instance, "the vendor's organization has no instance")
	assert.Equal(t, fake.licenses.rows[KaitenLicenseSlug]["id"], instance["licenseId"])
	assert.Equal(t, fake.customers.rows[platformCustomerSlug]["id"], instance["customerId"])
}

func TestConfigureStopsAtTheFirstRealFailure(t *testing.T) {
	t.Parallel()

	fake := newCoreFake()
	fake.failRoute, fake.failStatus = "POST /entitlements", http.StatusInternalServerError
	client := startCoreFake(t, fake)

	err := Configure(t.Context(), client, uuid.MustParse(testPlatformOrganizationID), testZones())

	require.Error(t, err)
	assert.Contains(t, err.Error(), `create entitlement "`+Catalog()[0].Slug+`"`)
	assert.Empty(t, fake.licenses.slugs(), "nothing behind the failed step ran")
	assert.Empty(t, fake.instances.slugs(), "nothing behind the failed step ran")
}

func TestConfigureRequiresAPlatformOrganization(t *testing.T) {
	t.Parallel()

	fake := newCoreFake()
	client := startCoreFake(t, fake)

	require.Error(t, Configure(t.Context(), client, uuid.Nil, testZones()))
	assert.Empty(t, fake.requests, "nothing should be created without an organization to create it in")
}

// A zone's metadata is validated against the organization's declared MetadataField
// schemas, and this organization declares none -- so sending any is a 422.
func TestConfigureCreatesZonesWithoutMetadata(t *testing.T) {
	t.Parallel()

	fake := newCoreFake()
	configure(t, startCoreFake(t, fake))

	bodies := fake.bodiesFor(http.MethodPost, "/deployment-zones")
	require.Len(t, bodies, len(testZones()))

	for index, body := range bodies {
		zone := testZones()[index]
		assert.Equal(t, zone.Name, body["name"])
		assert.Equal(t, zone.Type, body["type"])
		assert.Equal(t, zone.Description, body["description"])
		assert.NotContains(t, body, "metadata")
	}
}

// An existing KbK where an operator registered the Kaiten organization by hand,
// under a customer of their own -- register-fleet's default slug, here -- on Beta
// Tester: the instance is adopted with everything it had, put on the Kaiten licence,
// and nothing is created beside it. Refusing it would fail the bootstrap Job, and with
// it the helm upgrade.
func TestConfigureAdoptsAKaitenInstanceRegisteredByHand(t *testing.T) {
	t.Parallel()

	fake := newCoreFake()
	handMade := "dogfooding-" + testPlatformOrganizationID
	fake.customers.put(handMade, map[string]any{"id": "customer-by-hand", "slug": handMade})
	fake.licenses.put(BetaTesterLicenseSlug, map[string]any{"id": "license-old-beta", "slug": BetaTesterLicenseSlug, "name": "Beta Tester", "type": "COMMUNITY"})
	fake.instances.put(testPlatformOrganizationID, map[string]any{
		"id": "instance-by-hand", "slug": testPlatformOrganizationID, "name": "Kaiten (by hand)",
		"customerId": "customer-by-hand", "customerSlug": handMade, "licenseId": "license-old-beta",
		"metadata": map[string]any{"region": "eu"},
	})

	configure(t, startCoreFake(t, fake))

	adopted := fake.instances.rows[testPlatformOrganizationID]
	assert.Equal(t, "instance-by-hand", adopted["id"], "the instance was recreated, losing its usage")
	assert.Equal(t, "customer-by-hand", adopted["customerId"], "the instance changed customer")
	assert.Equal(t, "Kaiten (by hand)", adopted["name"])
	assert.Equal(t, map[string]any{"region": "eu"}, adopted["metadata"])
	assert.Equal(t, fake.licenses.rows[KaitenLicenseSlug]["id"], adopted["licenseId"], "not on the Kaiten licence")
	assert.Nil(t, fake.customers.rows[platformCustomerSlug], "a second Kaiten customer was created beside the adopted one")
	assert.Len(t, fake.instances.slugs(), 1, "a second Kaiten instance was created beside the adopted one")
}

// An existing vendor family does not need its original version slug to survive.
func TestConfigureUsesVendorSuccessorWithoutRecreatingOriginal(t *testing.T) {
	t.Parallel()
	fake := newCoreFake()
	stray := BetaTesterLicenseSlug + "-v2"
	fake.licenses.put(stray, map[string]any{
		"id": "license-successor", "slug": stray, "familySlug": BetaTesterLicenseSlug,
		"name": "Beta tester successor", "type": "COMMUNITY", "versionName": "capability revision",
	})
	fake.instances.put("on-successor", map[string]any{"id": "instance-on-successor", "slug": "on-successor", "name": "Subscriber", "licenseId": "license-successor"})
	client := startCoreFake(t, fake)
	configure(t, client)
	assert.Nil(t, fake.licenses.rows[BetaTesterLicenseSlug], "original version was recreated")
	assert.Equal(t, "license-successor", fake.instances.rows["on-successor"]["licenseId"])
	assert.Equal(t, "capability revision", fake.licenses.rows[stray]["versionName"])
	assert.ElementsMatch(t, bootstrapGrantSlugs(), fake.grantsOf(stray).slugs())
	fake.reset()
	configure(t, client)
	for _, write := range fake.writes() {
		assert.NotContains(t, write, "/licenses", "a converged family was rewritten")
	}
}

func TestConfigureRetainsVendorHistoryAndUsesPublishedDefault(t *testing.T) {
	t.Parallel()
	fake := newCoreFake()
	client := startCoreFake(t, fake)
	configure(t, client)
	originalID := fake.licenses.rows[BetaTesterLicenseSlug]["id"]
	fake.licenses.rows[BetaTesterLicenseSlug]["isDefault"] = false
	for _, slug := range []string{"beta-default", "beta-newer", "beta-draft"} {
		state := "PUBLISHED"
		if slug == "beta-draft" {
			state = "DRAFT"
		}
		fake.licenses.put(slug, map[string]any{
			"id": "id-" + slug, "slug": slug, "familySlug": BetaTesterLicenseSlug,
			"name": "Chosen display name", "type": "COMMUNITY", "lifecycleState": state,
			"isDefault": slug == "beta-default", "versionName": "preserved",
		})
	}
	fake.grantsOf(BetaTesterLicenseSlug).rows[CustomerSlug]["value"] = map[string]any{"type": "number", "value": float64(19)}
	fake.grantsOf(BetaTesterLicenseSlug).remove(EntitlementSlug)
	fake.instances.put("historical", map[string]any{"id": "historical-id", "slug": "historical", "name": "Historical", "licenseId": originalID})
	fake.reset()
	configure(t, client)
	assert.Equal(t, originalID, fake.licenses.rows[BetaTesterLicenseSlug]["id"])
	assert.Equal(t, originalID, fake.instances.rows["historical"]["licenseId"], "bootstrap normalized a historical same-family contract")
	assert.Nil(t, fake.grantsOf(BetaTesterLicenseSlug).rows[EntitlementSlug], "historical counter was backfilled")
	assert.Equal(t, map[string]any{"type": "number", "value": float64(19)}, fake.grantsOf(BetaTesterLicenseSlug).rows[CustomerSlug]["value"])
	for _, slug := range []string{"beta-default", "beta-newer", "beta-draft"} {
		require.NotNil(t, fake.licenses.rows[slug])
	}
	for _, write := range fake.writes() {
		assert.False(t, strings.HasPrefix(write, "DELETE /licenses"), write)
		assert.NotContains(t, write, "/licenses/"+BetaTesterLicenseSlug+"/", "historical grants changed")
		assert.NotContains(t, write, "/licenses/beta-newer/", "non-current grants changed")
		assert.NotContains(t, write, "/licenses/beta-draft/", "draft grants changed")
	}
}

// A KbK that sells its own plans: kaiten.sh's Cloud plans are made outside this
// package, in families of their own, and a paying instance sits on one. Core
// refuses to move an instance with a live subscription, so pruning them failed
// the bootstrap; a plan nobody had bought yet would have been deleted.
func TestConfigureLeavesAPlanOutsideTheDeclaredFamiliesAlone(t *testing.T) {
	t.Parallel()

	fake := newCoreFake()
	client := startCoreFake(t, fake)
	configure(t, client)

	fake.licenses.put("kaiten-growth", map[string]any{
		"id": "license-kaiten-growth", "slug": "kaiten-growth", "name": "Cloud Growth", "type": "PAID",
	})
	fake.grantsOf("kaiten-growth").put(CustomerSlug, map[string]any{
		"entitlementSlug": CustomerSlug, "value": map[string]any{"type": "number", "value": float64(50)},
	})
	fake.instances.put("paying-instance", map[string]any{
		"id": "instance-paying", "slug": "paying-instance", "name": "Acme Robotics", "customerId": "customer-paying",
		"licenseId": "license-kaiten-growth",
	})
	fake.reset()

	configure(t, client)

	require.NotNil(t, fake.licenses.rows["kaiten-growth"], "the plan was deleted")
	assert.Equal(t, "license-kaiten-growth", fake.instances.rows["paying-instance"]["licenseId"], "the paying instance was moved")
	assert.Equal(t, map[string]any{"type": "number", "value": float64(50)},
		fake.grantsOf("kaiten-growth").rows[CustomerSlug]["value"], "the plan's own quota was overwritten")
	// The one write the plan gets is the hidden counters every licence grants,
	// unlimited, so that a gated create on its instance does not fail closed.
	for _, write := range fake.writes() {
		assert.NotContains(t, write, "paying-instance", "the paying instance was written to: %s", write)
		if strings.Contains(write, "kaiten-growth") {
			assert.Equal(t, "POST /licenses/kaiten-growth/entitlements", write, "the plan was written to: %s", write)
		}
	}
}

func TestConfigureRetainsNonCurrentVendorVersion(t *testing.T) {
	t.Parallel()
	fake := newCoreFake()
	client := startCoreFake(t, fake)
	configure(t, client)
	stray := BetaTesterLicenseSlug + "-v2"
	fake.licenses.put(stray, map[string]any{"id": "successor-id", "slug": stray, "familySlug": BetaTesterLicenseSlug, "name": "Newer but not default", "type": "COMMUNITY"})
	fake.reset()
	configure(t, client)
	require.NotNil(t, fake.licenses.rows[stray])
	assert.Empty(t, fake.grantsOf(stray).slugs(), "bootstrap converged non-current grants")
}
