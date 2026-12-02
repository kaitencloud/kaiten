package kbkbootstrap

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const testLicenseID = "3a5e6c7d-8b9a-4c1d-8e2f-0a1b2c3d4e5f"

// testOrganizationIDs are the ids the fake Platform API hands back, and the
// reason the fixture asks for them at all: org_demo_sandbox's is a
// hand-written value rather than one derived from its external id, which is
// what Core's `saas` profile actually holds -- so a fixture that derived
// instead of asking would fail these assertions the same way it would fail
// in a real local stack.
var testOrganizationIDs = map[string]string{
	"org_demo_sandbox": "c2d3e4f5-a6b7-4c8d-9e0f-1a2b3c4d5e6f",
}

// fakeEnsurer answers the fixture's identity lookups and records what it was asked,
// which is how the "never renames" assertion is made.
type fakeEnsurer struct {
	inputs []sdk.EnsureOrganizationInput
	err    error
}

func (f *fakeEnsurer) Ensure(_ context.Context, input sdk.EnsureOrganizationInput) (sdk.Organization, error) {
	f.inputs = append(f.inputs, input)
	if f.err != nil {
		return sdk.Organization{}, f.err
	}

	id, ok := testOrganizationIDs[input.ExternalID]
	if !ok {
		return sdk.Organization{}, assertUnknownOrganization(input.ExternalID)
	}

	return sdk.Organization{
		Id:         id,
		ExternalId: input.ExternalID,
		Name:       organizationName(input.ExternalID),
	}, nil
}

func assertUnknownOrganization(externalID string) error {
	return &sdk.Error{StatusCode: http.StatusNotFound, Status: "unknown organization " + externalID}
}

// organizationName is the display name the fake Platform API reports, standing in for
// the one Core's dev seeder wrote. The fixture must take its names from here rather
// than carry its own copy, which is what the naming assertions check.
func organizationName(externalID string) string {
	return strings.ToUpper(strings.TrimPrefix(externalID, "org_"))
}

// fixtureKaiten is a routed Core API that answers the few reads the fixture and the
// fleet registration make -- a licence id, a customer id and an instance's metadata --
// and records every request, so a test can assert on the conversation itself.
type fixtureKaiten struct {
	requests []recordedRequest

	// conflicts answers "METHOD /path" with a 409, which is how a re-run against
	// rows a previous run created is simulated.
	conflicts map[string]bool

	// instanceMetadata is what GET /instances/{slug} reports, so a test can put an
	// instance that predates the demo marker in front of the fixture.
	instanceMetadata map[string]map[string]any

	// instanceCustomers is the customer GET /instances/{slug} reports as the owner.
	// Only the fleet registration reads it, and only after a conflict, which is the
	// one place where "who holds this slug" is the question being asked.
	instanceCustomers map[string]string

	// failures answers "METHOD /path" with a status, for the paths a test wants to
	// see the fixture give up on.
	failures map[string]int
}

func newFixtureKaiten() *fixtureKaiten {
	return &fixtureKaiten{
		conflicts:         map[string]bool{},
		instanceMetadata:  map[string]map[string]any{},
		instanceCustomers: map[string]string{},
		failures:          map[string]int{},
	}
}

// testCustomerID is the id the fake reports for a customer, derived from its slug so
// an assertion can name the value the instance create should have carried.
func testCustomerID(customerSlug string) string {
	return "customer-of-" + customerSlug
}

// testZoneID is the same trick for a deployment zone: the fleet registration turns a
// zone slug into an id, and an assertion has to be able to name the id it expected.
func testZoneID(zoneSlug string) string {
	return "zone-of-" + zoneSlug
}

func (f *fixtureKaiten) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	body := map[string]any{}
	_ = json.NewDecoder(r.Body).Decode(&body)
	f.requests = append(f.requests, recordedRequest{method: r.Method, path: r.URL.Path, body: body})

	route := r.Method + " " + r.URL.Path
	w.Header().Set("Content-Type", "application/json")

	if status, failed := f.failures[route]; failed {
		w.WriteHeader(status)
		_, _ = w.Write([]byte(`{}`))

		return
	}
	if f.conflicts[route] {
		w.WriteHeader(http.StatusConflict)
		_, _ = w.Write([]byte(`{}`))

		return
	}

	switch {
	case r.Method == http.MethodGet && r.URL.Path == "/licenses":
		f.write(w, http.StatusOK, page([]map[string]any{{"id": testLicenseID, "slug": BetaTesterLicenseSlug, "familyId": familyID(BetaTesterLicenseSlug), "type": "COMMUNITY", "lifecycleState": "PUBLISHED"}}))
	case r.Method == http.MethodGet && r.URL.Path == "/license-families":
		f.write(w, http.StatusOK, page([]map[string]any{{"id": familyID(BetaTesterLicenseSlug), "slug": BetaTesterLicenseSlug, "currentVersion": map[string]any{"id": testLicenseID, "slug": BetaTesterLicenseSlug, "familyId": familyID(BetaTesterLicenseSlug), "type": "COMMUNITY", "lifecycleState": "PUBLISHED"}}}))
	case r.Method == http.MethodGet && strings.HasPrefix(r.URL.Path, "/licenses/"):
		f.write(w, http.StatusOK, map[string]any{"id": testLicenseID, "name": "Beta Tester", "type": "COMMUNITY"})
	case r.Method == http.MethodPost && r.URL.Path == "/entitlements":
		f.write(w, http.StatusCreated, map[string]any{"id": "entitlement", "slug": body["slug"], "name": body["name"]})
	case r.Method == http.MethodPost && r.URL.Path == "/customers":
		slug, _ := body["slug"].(string)
		f.write(w, http.StatusCreated, map[string]any{"id": testCustomerID(slug), "name": body["name"]})
	case r.Method == http.MethodGet && strings.HasPrefix(r.URL.Path, "/customers/"):
		slug := strings.TrimPrefix(r.URL.Path, "/customers/")
		f.write(w, http.StatusOK, map[string]any{"id": testCustomerID(slug), "name": slug})
	case r.Method == http.MethodPost && r.URL.Path == "/instances":
		f.write(w, http.StatusCreated, map[string]any{"id": "instance", "customerId": body["customerId"]})
	case r.Method == http.MethodGet && strings.HasPrefix(r.URL.Path, "/instances/"):
		slug := strings.TrimPrefix(r.URL.Path, "/instances/")
		metadata := f.instanceMetadata[slug]
		if metadata == nil {
			metadata = map[string]any{}
		}
		f.write(w, http.StatusOK, map[string]any{
			"id":         slug,
			"metadata":   metadata,
			"customerId": f.instanceCustomers[slug],
		})
	case r.Method == http.MethodGet && strings.HasPrefix(r.URL.Path, "/deployment-zones/"):
		slug := strings.TrimPrefix(r.URL.Path, "/deployment-zones/")
		f.write(w, http.StatusOK, map[string]any{"id": testZoneID(slug), "name": slug, "slug": slug})
	default:
		// Every mutation that reads nothing back: the two PATCHes and the PUT.
		w.WriteHeader(http.StatusNoContent)
	}
}

func (f *fixtureKaiten) write(w http.ResponseWriter, status int, payload map[string]any) {
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func (f *fixtureKaiten) routes() []string {
	routes := make([]string, 0, len(f.requests))
	for _, request := range f.requests {
		routes = append(routes, request.method+" "+request.path)
	}

	return routes
}

func (f *fixtureKaiten) bodiesFor(method, path string) []map[string]any {
	bodies := []map[string]any{}
	for _, request := range f.requests {
		if request.method == method && request.path == path {
			bodies = append(bodies, request.body)
		}
	}

	return bodies
}

func startFixtureKaiten(t *testing.T, fake *fixtureKaiten) *sdk.Client {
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

// TestTrackedOrganizationsExcludeTheMeteringOrganization guards the one entry that
// must not be in this list: the organization everything reports *to* would otherwise
// be given an instance and start metering itself.
func TestTrackedOrganizationsExcludeTheMeteringOrganization(t *testing.T) {
	t.Parallel()

	sandboxes := 0
	for _, tracked := range trackedOrganizations {
		assert.NotEqual(t, "org_dogfooding", tracked.ExternalID,
			"the metering organization must not report to itself")
		if tracked.DemoSandbox {
			sandboxes++
		}
	}

	// The demo-sandbox flag's targeting rule matches instance metadata, so more
	// than one sandbox would make GET /demo/status true for several organizations.
	assert.Equal(t, 1, sandboxes, "exactly one tracked organization is the demo sandbox")
}

func TestSeedLocalFixtureCreatesOneTrackedCustomerAndInstancePerOrganization(t *testing.T) {
	t.Parallel()

	fake := newFixtureKaiten()
	client := startFixtureKaiten(t, fake)
	ensurer := &fakeEnsurer{}

	require.NoError(t, SeedLocalFixture(context.Background(), client, ensurer))

	// The licence is read once for the whole run, then one customer and one
	// instance per organization, each stamped healthy and active.
	expected := []string{"GET /licenses", "GET /license-families"}
	for _, tracked := range trackedOrganizations {
		id := testOrganizationIDs[tracked.ExternalID]
		expected = append(
			expected,
			"POST /customers",
			"POST /instances",
			"PATCH /instances/"+id,
			"PATCH /instances/"+id,
		)
	}
	assert.Equal(t, expected, fake.routes())
}

// TestSeedLocalFixtureNamesRowsAfterTheOrganizationItResolved is the assertion that
// keeps the fixture from carrying its own copy of Core's dev data: every identifier it
// writes comes from the Ensure response.
func TestSeedLocalFixtureNamesRowsAfterTheOrganizationItResolved(t *testing.T) {
	t.Parallel()

	fake := newFixtureKaiten()
	client := startFixtureKaiten(t, fake)

	require.NoError(t, SeedLocalFixture(context.Background(), client, &fakeEnsurer{}))

	customers := fake.bodiesFor(http.MethodPost, "/customers")
	instances := fake.bodiesFor(http.MethodPost, "/instances")
	require.Len(t, customers, len(trackedOrganizations))
	require.Len(t, instances, len(trackedOrganizations))

	for index, tracked := range trackedOrganizations {
		id := testOrganizationIDs[tracked.ExternalID]
		name := organizationName(tracked.ExternalID)

		assert.Equal(t, "dogfooding-"+id, customers[index]["slug"])
		assert.Equal(t, id, customers[index]["externalCustomerId"])
		assert.Equal(t, name+" Dogfooding", customers[index]["name"])

		// The instance slug IS the organization id: Core's reporter names an
		// instance by the reporting organization, so this is what makes a report
		// land rather than 404.
		assert.Equal(t, id, instances[index]["slug"])
		assert.Equal(t, testCustomerID("dogfooding-"+id), instances[index]["customerId"])
		assert.Equal(t, testLicenseID, instances[index]["licenseId"])
		// metadata, not platform: kaiten merged the two blobs and now refuses
		// the latter, so the keys moved rather than the row losing them.
		// Subset because the sandbox row also carries the demo marker, which
		// TestSeedLocalFixtureMarksOnlyTheSandboxInstance is what pins.
		assert.Subset(t, instances[index]["metadata"], map[string]any{
			"organizationId": id,
			"sourceOrgName":  name,
			"type":           "dogfooding",
		})
		assert.NotContains(t, instances[index], "platform",
			"sending it at all is a 422: the request body refuses unknown properties")
	}
}

// TestSeedLocalFixtureNeverRenamesTheOrganizationsItResolves pins the read-only half
// of the lookup. Ensure applies a name it is given to an organization that already
// exists, so sending one would let this fixture rename rows Core's dev seeder owns.
func TestSeedLocalFixtureNeverRenamesTheOrganizationsItResolves(t *testing.T) {
	t.Parallel()

	fake := newFixtureKaiten()
	client := startFixtureKaiten(t, fake)
	ensurer := &fakeEnsurer{}

	require.NoError(t, SeedLocalFixture(context.Background(), client, ensurer))

	require.Len(t, ensurer.inputs, len(trackedOrganizations))
	for _, input := range ensurer.inputs {
		assert.Nil(t, input.Name, "resolving an organization must not rename it")
	}
}

// TestSeedLocalFixtureMarksOnlyTheSandboxInstance guards the flag targeting: the
// demo-sandbox rule matches on this metadata, so a marker on the wrong instance would
// answer GET /demo/status true for an organization that is not one.
func TestSeedLocalFixtureMarksOnlyTheSandboxInstance(t *testing.T) {
	t.Parallel()

	fake := newFixtureKaiten()
	client := startFixtureKaiten(t, fake)

	require.NoError(t, SeedLocalFixture(context.Background(), client, &fakeEnsurer{}))

	instances := fake.bodiesFor(http.MethodPost, "/instances")
	require.Len(t, instances, len(trackedOrganizations))

	// Asserted on the MARKER rather than on the whole map. metadata carries the
	// row's identity keys now too -- it absorbed platform -- so equality against
	// a one-key map would be testing that this fixture writes nothing else,
	// which is not what this test is about and is covered where it is.
	for index, tracked := range trackedOrganizations {
		metadata, ok := instances[index]["metadata"].(map[string]any)
		require.True(t, ok, "%s carries no metadata at all", tracked.ExternalID)

		if tracked.DemoSandbox {
			assert.Equal(t, true, metadata[demoMetadataKey], "%s is the demo sandbox", tracked.ExternalID)

			continue
		}
		assert.NotContains(t, metadata, demoMetadataKey, "%s is not a demo sandbox", tracked.ExternalID)
	}
}

// TestSeedLocalFixtureLicensesEveryInstanceForTheSameWindow keeps the window a
// property of the run rather than of each instance, so re-reading two instances does
// not show two different licence periods.
func TestSeedLocalFixtureLicensesEveryInstanceForTheSameWindow(t *testing.T) {
	t.Parallel()

	fake := newFixtureKaiten()
	client := startFixtureKaiten(t, fake)

	require.NoError(t, SeedLocalFixture(context.Background(), client, &fakeEnsurer{}))

	instances := fake.bodiesFor(http.MethodPost, "/instances")
	require.NotEmpty(t, instances)

	start, err := time.Parse(time.RFC3339, instances[0]["startLicenseDate"].(string))
	require.NoError(t, err)
	end, err := time.Parse(time.RFC3339, instances[0]["endLicenseDate"].(string))
	require.NoError(t, err)
	assert.Equal(t, start.AddDate(localLicenseYears, 0, 0), end)

	for _, instance := range instances[1:] {
		assert.Equal(t, instances[0]["startLicenseDate"], instance["startLicenseDate"])
		assert.Equal(t, instances[0]["endLicenseDate"], instance["endLicenseDate"])
	}
}

// TestSeedLocalFixtureIsSafeToRerun is the whole re-run path: the rows are already
// there, so both creates conflict, the customer id is read back rather than guessed,
// and the run still converges.
func TestSeedLocalFixtureIsSafeToRerun(t *testing.T) {
	t.Parallel()

	fake := newFixtureKaiten()
	fake.conflicts["POST /customers"] = true
	fake.conflicts["POST /instances"] = true
	for _, id := range testOrganizationIDs {
		fake.instanceMetadata[id] = map[string]any{demoMetadataKey: true}
	}
	client := startFixtureKaiten(t, fake)

	require.NoError(t, SeedLocalFixture(context.Background(), client, &fakeEnsurer{}))

	routes := fake.routes()
	for _, tracked := range trackedOrganizations {
		id := testOrganizationIDs[tracked.ExternalID]
		assert.Contains(t, routes, "GET /customers/dogfooding-"+id,
			"a conflicting create must read the customer id back")
		// Still stamped: the PATCHes set a value rather than change one, which is
		// what lets an interrupted first run converge on the second.
		assert.Contains(t, routes, "PATCH /instances/"+id)
	}
	assert.NotContains(t, routes, "PUT /instances/"+testOrganizationIDs["org_demo_sandbox"],
		"an instance that already carries the marker must not be rewritten")
}

// TestSeedLocalFixtureAddsTheDemoMarkerToAnInstanceThatPredatesIt covers the stack
// whose sandbox instance was created before the marker existed. Only that instance is
// rewritten: a whole-instance update is the only way to change metadata, so it happens
// as narrowly as possible.
func TestSeedLocalFixtureAddsTheDemoMarkerToAnInstanceThatPredatesIt(t *testing.T) {
	t.Parallel()

	sandboxID := testOrganizationIDs["org_demo_sandbox"]

	fake := newFixtureKaiten()
	fake.conflicts["POST /customers"] = true
	fake.conflicts["POST /instances"] = true
	client := startFixtureKaiten(t, fake)

	require.NoError(t, SeedLocalFixture(context.Background(), client, &fakeEnsurer{}))

	updates := []string{}
	for _, route := range fake.routes() {
		if strings.HasPrefix(route, http.MethodPut+" ") {
			updates = append(updates, route)
		}
	}
	assert.Equal(t, []string{"PUT /instances/" + sandboxID}, updates)

	bodies := fake.bodiesFor(http.MethodPut, "/instances/"+sandboxID)
	require.Len(t, bodies, 1)

	// The marker is added to the identity keys rather than written over them.
	// They used to be two blobs, so replacing metadata wholesale cost nothing;
	// now it would strip the row of what the slug was derived from -- and this
	// is a full-replace PUT, so what is absent here is what is cleared.
	assert.Equal(t, map[string]any{
		demoMetadataKey:  true,
		"organizationId": sandboxID,
		"sourceOrgName":  organizationName("org_demo_sandbox"),
		"type":           "dogfooding",
	}, bodies[0]["metadata"])
}

func TestSeedLocalFixtureStopsWhenTheLicenceIsMissing(t *testing.T) {
	t.Parallel()

	fake := newFixtureKaiten()
	fake.failures["GET /license-families"] = http.StatusNotFound
	client := startFixtureKaiten(t, fake)

	err := SeedLocalFixture(context.Background(), client, &fakeEnsurer{})

	require.Error(t, err)
	assert.Contains(t, err.Error(), BetaTesterLicenseSlug)
	// Nothing else was attempted: the licence every instance is issued does not
	// exist, so creating customers would leave rows nothing can be licensed with.
	assert.Equal(t, []string{"GET /licenses", "GET /license-families"}, fake.routes())
}

// TestSeedLocalFixtureNamesTheOrganizationItFailedOn: a failure part-way through a
// list is only actionable if it says which entry.
func TestSeedLocalFixtureNamesTheOrganizationItFailedOn(t *testing.T) {
	t.Parallel()

	fake := newFixtureKaiten()
	fake.failures["POST /customers"] = http.StatusInternalServerError
	client := startFixtureKaiten(t, fake)

	err := SeedLocalFixture(context.Background(), client, &fakeEnsurer{})

	require.Error(t, err)
	assert.Contains(t, err.Error(), trackedOrganizations[0].ExternalID)
}
