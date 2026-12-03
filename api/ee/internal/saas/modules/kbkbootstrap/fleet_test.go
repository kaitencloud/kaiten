package kbkbootstrap

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// testFleetClerkOrg stands in for the organization id an installation's own identity
// provider holds. Whether it looks like a Clerk id is irrelevant to the derivation --
// the input is any string -- and it is written to look like one because that is what
// an operator will be pasting.
const testFleetClerkOrg = "org_2fLeEtInStAlL"

func minimalRegistration() FleetRegistration {
	return FleetRegistration{
		ExternalOrganizationID: testFleetClerkOrg,
		CustomerName:           "Northwind",
	}
}

// TestRegisterFleetInstanceUsesTheDerivedSlug is the assertion the whole task exists
// for: the instance is created under externalid.DeriveOrganizationID of the
// installation's organization, because that is the slug its reporter names. Anything
// else registers a row no report ever finds, and every gated create in that
// installation answers 503.
func TestRegisterFleetInstanceUsesTheDerivedSlug(t *testing.T) {
	t.Parallel()

	fake := newFixtureKaiten()
	client := startFixtureKaiten(t, fake)

	result, err := RegisterFleetInstance(context.Background(), client, minimalRegistration(), testZones())
	require.NoError(t, err)

	wantSlug := externalid.DeriveOrganizationID(testFleetClerkOrg).String()
	assert.Equal(t, wantSlug, result.InstanceSlug)
	assert.True(t, result.InstanceCreated)
	assert.True(t, result.CustomerCreated)

	bodies := fake.bodiesFor(http.MethodPost, "/instances")
	require.Len(t, bodies, 1)
	assert.Equal(t, wantSlug, bodies[0]["slug"])
	assert.Equal(t, testCustomerID("fleet-"+wantSlug), bodies[0]["customerId"])
	assert.Equal(t, testLicenseID, bodies[0]["licenseId"])

	// The derivation is recorded on the row, so that an operator comparing the
	// console against what the reporter sends can see what the slug came from.
	//
	// In metadata, which is now the only such blob: kaiten merged platform into
	// it and refuses the old field outright, so a body still carrying one is a
	// 422 rather than an ignored key.
	metadata, ok := bodies[0]["metadata"].(map[string]any)
	require.True(t, ok, "the instance carries its deployment facts")
	assert.Equal(t, wantSlug, metadata["organizationId"])
	assert.Equal(t, testFleetClerkOrg, metadata["externalOrganizationId"])
	assert.Equal(t, "self-managed", metadata["type"])
	assert.NotContains(t, bodies[0], "platform", "the API refuses this field")
}

// TestRegisterFleetInstanceIssuesTheDefaultLicence pins the licence to the one
// Licenses() declares as default rather than to a literal, so this command and
// Configure cannot end up naming different licences.
func TestRegisterFleetInstanceIssuesTheDefaultLicence(t *testing.T) {
	t.Parallel()

	fake := newFixtureKaiten()
	client := startFixtureKaiten(t, fake)

	result, err := RegisterFleetInstance(context.Background(), client, minimalRegistration(), testZones())
	require.NoError(t, err)

	wantSlug, err := defaultLicenseSlug()
	require.NoError(t, err)
	assert.Equal(t, wantSlug, result.LicenseSlug)
	assert.Contains(t, fake.routes(), "GET /licenses/"+wantSlug)
}

func TestRegisterFleetInstanceDefaultsTheLicenceWindow(t *testing.T) {
	t.Parallel()

	fake := newFixtureKaiten()
	client := startFixtureKaiten(t, fake)

	_, err := RegisterFleetInstance(context.Background(), client, minimalRegistration(), testZones())
	require.NoError(t, err)

	bodies := fake.bodiesFor(http.MethodPost, "/instances")
	require.Len(t, bodies, 1)

	start, err := time.Parse(time.RFC3339, bodies[0]["startLicenseDate"].(string))
	require.NoError(t, err)
	end, err := time.Parse(time.RFC3339, bodies[0]["endLicenseDate"].(string))
	require.NoError(t, err)

	assert.Equal(t, defaultLicenseYears, end.Year()-start.Year())
	assert.WithinDuration(t, time.Now().UTC(), start, time.Minute)
}

// TestRegisterFleetInstanceStampsTheLifecycleStage covers the field create cannot
// carry: an instance is commercially live, and only a PATCH can say so.
func TestRegisterFleetInstanceStampsTheLifecycleStage(t *testing.T) {
	t.Parallel()

	fake := newFixtureKaiten()
	client := startFixtureKaiten(t, fake)

	registration := minimalRegistration()
	_, err := RegisterFleetInstance(context.Background(), client, registration, testZones())
	require.NoError(t, err)

	slug := externalid.DeriveOrganizationID(testFleetClerkOrg).String()
	assert.Contains(t, fake.routes(), "PATCH /instances/"+slug)

	// And, unlike the local fixture, the health status is left alone: a real
	// installation reports its own, and stamping HEALTHY here would assert
	// something this command has not observed.
	assert.Len(t, fake.bodiesFor(http.MethodPatch, "/instances/"+slug), 1)
}

// TestRegisterFleetInstanceOverridesDerivationWithALiteralID covers the installation
// whose organization row predates JIT derivation: deriving for one of those produces
// a slug no report names, so the literal id has to win.
func TestRegisterFleetInstanceOverridesDerivationWithALiteralID(t *testing.T) {
	t.Parallel()

	fake := newFixtureKaiten()
	client := startFixtureKaiten(t, fake)

	registration := minimalRegistration()
	registration.OrganizationID = "00000000-0000-0000-0000-000000000001"

	result, err := RegisterFleetInstance(context.Background(), client, registration, testZones())
	require.NoError(t, err)

	assert.Equal(t, registration.OrganizationID, result.InstanceSlug)
	assert.NotEqual(t, externalid.DeriveOrganizationID(testFleetClerkOrg).String(), result.InstanceSlug)
}

// TestRegisterFleetInstanceIsSafeToRerun is what makes this command usable a second
// time after a half-finished run: both creates converge on a conflict.
func TestRegisterFleetInstanceIsSafeToRerun(t *testing.T) {
	t.Parallel()

	slug := externalid.DeriveOrganizationID(testFleetClerkOrg).String()

	fake := newFixtureKaiten()
	fake.conflicts["POST /customers"] = true
	fake.conflicts["POST /instances"] = true
	fake.instanceCustomers[slug] = testCustomerID("fleet-" + slug)
	client := startFixtureKaiten(t, fake)

	result, err := RegisterFleetInstance(context.Background(), client, minimalRegistration(), testZones())
	require.NoError(t, err)

	assert.Equal(t, slug, result.InstanceSlug)
	assert.False(t, result.InstanceCreated)
	assert.False(t, result.CustomerCreated)
	assert.Contains(t, fake.routes(), "GET /customers/fleet-"+slug)
}

// TestRegisterFleetInstanceRefusesAnotherCustomersSlug is the one conflict that is
// not convergence. Treating it as one would rewrite that instance's licence and zone
// and re-point its usage under this registration's customer, with nothing downstream
// able to tell that it had happened.
func TestRegisterFleetInstanceRefusesAnotherCustomersSlug(t *testing.T) {
	t.Parallel()

	slug := externalid.DeriveOrganizationID(testFleetClerkOrg).String()

	fake := newFixtureKaiten()
	fake.conflicts["POST /instances"] = true
	fake.instanceCustomers[slug] = "somebody-else"
	client := startFixtureKaiten(t, fake)

	_, err := RegisterFleetInstance(context.Background(), client, minimalRegistration(), testZones())
	require.ErrorIs(t, err, ErrSlugHeldByAnotherInstance)

	// And it does not write: no PUT, and no lifecycle PATCH either.
	assert.NotContains(t, fake.routes(), "PUT /instances/"+slug)
	assert.NotContains(t, fake.routes(), "PATCH /instances/"+slug)
}

func TestRegisterFleetInstanceResolvesADeclaredZone(t *testing.T) {
	t.Parallel()

	fake := newFixtureKaiten()
	client := startFixtureKaiten(t, fake)

	registration := minimalRegistration()
	registration.DeploymentZoneSlug = testZones()[0].Slug

	_, err := RegisterFleetInstance(context.Background(), client, registration, testZones())
	require.NoError(t, err)

	bodies := fake.bodiesFor(http.MethodPost, "/instances")
	require.Len(t, bodies, 1)
	assert.Equal(t, testZoneID(registration.DeploymentZoneSlug), bodies[0]["deploymentZoneId"])
}

// TestRegisterFleetInstanceRejectsAnUndeclaredZone checks the failure happens before
// Core is asked: Core answers 404 for both a typo and a zone that was never created,
// and only the first is something the operator fixes by retyping.
func TestRegisterFleetInstanceRejectsAnUndeclaredZone(t *testing.T) {
	t.Parallel()

	fake := newFixtureKaiten()
	client := startFixtureKaiten(t, fake)

	registration := minimalRegistration()
	registration.DeploymentZoneSlug = "eu-west-1"

	_, err := RegisterFleetInstance(context.Background(), client, registration, testZones())
	require.Error(t, err)
	assert.ErrorContains(t, err, "eu-west-1")
	for _, zone := range testZones() {
		assert.ErrorContains(t, err, zone.Slug, "the error names the zones that do exist")
	}

	assert.NotContains(t, fake.routes(), "POST /instances")
}

func TestRegisterFleetInstanceMarksADemoSandbox(t *testing.T) {
	t.Parallel()

	fake := newFixtureKaiten()
	client := startFixtureKaiten(t, fake)

	registration := minimalRegistration()
	registration.DemoSandbox = true

	_, err := RegisterFleetInstance(context.Background(), client, registration, testZones())
	require.NoError(t, err)

	bodies := fake.bodiesFor(http.MethodPost, "/instances")
	require.Len(t, bodies, 1)
	metadata, ok := bodies[0]["metadata"].(map[string]any)
	require.True(t, ok)
	assert.Equal(t, true, metadata[demoMetadataKey])
}

func TestRegisterFleetInstanceRejects(t *testing.T) {
	t.Parallel()

	tests := map[string]struct {
		registration FleetRegistration
		wantContains string
	}{
		"no organization at all": {
			registration: FleetRegistration{CustomerName: "Northwind"},
			wantContains: "external organization id",
		},
		"no customer name": {
			registration: FleetRegistration{ExternalOrganizationID: testFleetClerkOrg},
			wantContains: "customer name is required",
		},
		"a licence window that ends before it starts": {
			registration: FleetRegistration{
				ExternalOrganizationID: testFleetClerkOrg,
				CustomerName:           "Northwind",
				StartLicenseDate:       time.Date(2026, time.August, 24, 0, 0, 0, 0, time.UTC),
				EndLicenseDate:         time.Date(2026, time.August, 23, 0, 0, 0, 0, time.UTC),
			},
			wantContains: "before it starts",
		},
	}

	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			t.Parallel()

			fake := newFixtureKaiten()
			client := startFixtureKaiten(t, fake)

			_, err := RegisterFleetInstance(context.Background(), client, test.registration, testZones())
			require.Error(t, err)
			assert.ErrorContains(t, err, test.wantContains)
			assert.Empty(t, fake.routes(), "a rejected registration asks Core nothing")
		})
	}
}

// TestFleetCustomerSlugIsDerivedFromTheInstanceSlug pins the default: derived from
// the slug rather than from the customer's name, so that a re-run reaches the same
// customer even if the name was retyped, and two customers of the same name do not
// collide.
func TestFleetCustomerSlugIsDerivedFromTheInstanceSlug(t *testing.T) {
	t.Parallel()

	first, err := FleetRegistration{ExternalOrganizationID: testFleetClerkOrg, CustomerName: "Northwind"}.normalize()
	require.NoError(t, err)
	second, err := FleetRegistration{ExternalOrganizationID: testFleetClerkOrg, CustomerName: "Northwind Traders"}.normalize()
	require.NoError(t, err)

	assert.Equal(t, first.CustomerSlug, second.CustomerSlug)
	assert.Contains(t, first.CustomerSlug, externalid.DeriveOrganizationID(testFleetClerkOrg).String())
}
