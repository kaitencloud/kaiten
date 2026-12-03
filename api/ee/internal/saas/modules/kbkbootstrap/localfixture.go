package kbkbootstrap

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	sdk "github.com/kaitencloud/sdk-go"
)

// This file is the local-development half of the bootstrap, and the only part of
// this package that must never run against production KbK.
//
// Production KbK learns about a tracked instance from onboarding: a customer signs
// up, a fleet provisions them under a placeholder slug, and INSTANCE_CREATED arrives
// at saas-api's webhook, which creates that instance's Clerk organization and renames
// the instance to the slug the organization derives to (internal/modules/onboarding).
// Locally there is no onboarding, no Clerk and no operator -- but Core still reports
// usage the moment a dogfooding token exists, and a report names an instance by the
// reporting organization's id.
// With no instance under that slug every gated create in the local stack answers
// 503, which is exactly the fail-closed behaviour the reporter is supposed to have
// and a useless local stack.
//
// So this fixture creates, by hand, the rows onboarding would have created --
// over the API, like everything else here, and never by writing to Core's
// database.

// demoMetadataKey marks a tracked instance as a demo sandbox. It is the instance
// metadata the demo-sandbox flag's targeting rule matches
// (__kaiten.instance.metadata.demo == true, see flags.go), so the name is a
// contract with that rule rather than a label chosen here.
const demoMetadataKey = "demo"

// activeLifecycleStage is what an instance that is commercially live is stamped
// with. Free-form in Core; ACTIVE is the value its own console suggests.
const activeLifecycleStage = "ACTIVE"

// localLicenseYears is how long the fixture's licence window runs. Long enough that
// nobody has to think about it again, which is the only requirement a development
// window has.
const localLicenseYears = 10

// OrganizationEnsurer is the Platform API's ensure-organization, which is how this
// fixture learns a tracked organization's id.
//
// It has to ask rather than derive: an organization's id is normally derived from
// its external id, but a local stack's rows are created by Core's own dev seeder and
// one of them predates that rule and carries a hand-written uuid. Deriving would
// produce an instance slug no report ever names, and metering would fail closed
// against an instance that exists. Asking returns whatever the row actually says.
//
// An interface rather than *sdk.PlatformClient so the fixture is testable without
// one, the same reason kbkprovisioning.TokenMinter is an interface.
type OrganizationEnsurer interface {
	Ensure(ctx context.Context, input sdk.EnsureOrganizationInput) (sdk.Organization, error)
}

// trackedOrganization is one organization in the local stack whose usage is metered.
//
// Named by external id and nothing else: the id is asked for, and the display name
// comes back with it, so this list cannot drift from Core's dev seeder on either.
type trackedOrganization struct {
	ExternalID string

	// DemoSandbox marks the entry whose instance carries the demo marker. One
	// entry has it, and which one is a local convention: Core's dev seeder
	// leaves that organization deliberately empty so that something can seed
	// into it.
	DemoSandbox bool
}

// trackedOrganizations are the local dev organizations that report usage --
// every organization Core's `saas` profile creates for this stack except the
// metering organization itself (Kaiten/Dogfooding), which Configure registers on
// the Kaiten licence, as it does in every deployment.
var trackedOrganizations = []trackedOrganization{
	{ExternalID: "org_demo_sandbox", DemoSandbox: true},
}

// licenseWindow is the validity window every fixture instance is licensed for. One
// window for the whole run, so the instances agree.
type licenseWindow struct {
	start time.Time
	end   time.Time
}

// SeedLocalFixture creates one tracked customer and instance per local development
// organization, so that Core's reporter has somewhere to report to.
//
// Runs after Configure, and needs it: the instances are licensed with Beta tester,
// the licence every beta tester holds, which Configure creates.
//
// Safe to re-run. Every create tolerates a conflict as "already there", and the
// PATCHes that follow set a value rather than change one, so a second run converges
// what an interrupted first run left behind and otherwise changes nothing.
func SeedLocalFixture(ctx context.Context, client *sdk.Client, organizations OrganizationEnsurer) error {
	license, err := currentVendorLicense(ctx, client, BetaTesterLicenseSlug)
	if err != nil {
		return fmt.Errorf("get the %q license: %w", BetaTesterLicenseSlug, err)
	}
	if license.Id == nil || *license.Id == "" {
		return fmt.Errorf("the %q license carries no id", BetaTesterLicenseSlug)
	}

	start := time.Now().UTC()
	window := licenseWindow{start: start, end: start.AddDate(localLicenseYears, 0, 0)}

	for _, tracked := range trackedOrganizations {
		if err := seedTrackedOrganization(ctx, client, organizations, tracked, *license.Id, window); err != nil {
			return fmt.Errorf("seed tracked organization %q: %w", tracked.ExternalID, err)
		}
	}

	slog.InfoContext(ctx, "local tracked instances configured", "count", len(trackedOrganizations))

	return nil
}

func seedTrackedOrganization(
	ctx context.Context,
	client *sdk.Client,
	organizations OrganizationEnsurer,
	tracked trackedOrganization,
	licenseID string,
	window licenseWindow,
) error {
	// No name: this is a read of a row Core's dev seeder owns, and ensure applies a
	// name it is given to an organization that already exists.
	organization, err := organizations.Ensure(ctx, sdk.EnsureOrganizationInput{ExternalID: tracked.ExternalID})
	if err != nil {
		return fmt.Errorf("resolve organization: %w", err)
	}
	if organization.Id == "" {
		return fmt.Errorf("organization %q carries no id", tracked.ExternalID)
	}

	customerID, err := ensureTrackedCustomer(ctx, client, organization)
	if err != nil {
		return err
	}

	return ensureTrackedInstance(ctx, client, tracked, organization, customerID, licenseID, window)
}

// ensureTrackedCustomer creates the customer the tracked organization's instance
// hangs off, and returns its id.
//
// The id has to be read back on a conflict, unlike everywhere else in this package:
// an instance is created with its customer's id rather than its slug, so this is the
// one place where the value a re-run needs is not the value it sent.
func ensureTrackedCustomer(ctx context.Context, client *sdk.Client, organization sdk.Organization) (string, error) {
	slug := "dogfooding-" + organization.Id

	customer, err := client.Customers.Create(ctx, sdk.CustomerInput{
		Name:               organization.Name + " Dogfooding",
		ExternalCustomerID: ptrTo(organization.Id),
		Slug:               ptrTo(slug),
	})
	switch {
	case err == nil:
	case isAlreadyPresent(err):
		customer, err = client.Customers.Get(ctx, slug)
		if err != nil {
			return "", fmt.Errorf("get existing customer %q: %w", slug, err)
		}
	default:
		return "", fmt.Errorf("create customer %q: %w", slug, err)
	}

	if customer.Id == nil || *customer.Id == "" {
		return "", fmt.Errorf("customer %q carries no id", slug)
	}

	return *customer.Id, nil
}

// ensureTrackedInstance creates the instance Core reports this organization's usage
// against, then marks it healthy and commercially active.
//
// The slug IS the organization's id, and that is the whole point of the fixture:
// Core's reporter names an instance by the reporting organization's id, so this is
// the row that makes a report land. It is also the convention onboarding converges
// production onto, by renaming -- so the fixture creates directly what onboarding
// arrives at, rather than a local-only shape.
func ensureTrackedInstance(
	ctx context.Context,
	client *sdk.Client,
	tracked trackedOrganization,
	organization sdk.Organization,
	customerID string,
	licenseID string,
	window licenseWindow,
) error {
	slug := organization.Id

	input := sdk.InstanceInput{
		Name:        organization.Name + " Tracking",
		Description: "Dogfooding usage sink for " + organization.Name,
		CustomerID:  customerID,
		LicenseID:   licenseID,
		Metadata: map[string]any{
			"organizationId": organization.Id,
			"sourceOrgName":  organization.Name,
			"type":           "dogfooding",
		},
		StartLicenseDate: window.start,
		EndLicenseDate:   window.end,
		Slug:             ptrTo(slug),
	}
	// Into the map, not over it: see ensureFleetInstance. Replacing it would
	// drop the three keys just written above.
	if tracked.DemoSandbox {
		input.Metadata[demoMetadataKey] = true
	}

	_, err := client.Instances.Create(ctx, input)
	switch {
	case err == nil:
	case isAlreadyPresent(err):
		if err := convergeDemoMarker(ctx, client, tracked, slug, input); err != nil {
			return err
		}
	default:
		return fmt.Errorf("create instance %q: %w", slug, err)
	}

	// Internal tenants are healthy and commercially active. Two PATCHes rather than
	// two create fields, because create has neither.
	if err := client.Instances.UpdateStatus(ctx, slug, sdk.InstanceStatusHealthy); err != nil {
		return fmt.Errorf("mark instance %q healthy: %w", slug, err)
	}
	if err := client.Instances.UpdateLifecycleStage(ctx, slug, activeLifecycleStage); err != nil {
		return fmt.Errorf("set the lifecycle stage of instance %q: %w", slug, err)
	}

	return nil
}

// convergeDemoMarker puts the demo marker on a sandbox instance that does not have
// one, which is what a stack whose instance was created before the marker existed
// comes back to.
//
// A whole-instance update, because metadata is writable only by a create or an
// update -- PATCH carries the status and the lifecycle stage and nothing else. That
// rewrites fields nobody asked to change, which is why it happens only after a
// conflict and only when the marker is genuinely absent: an instance this fixture
// just created already carries it, and rewriting every instance on every run would
// move the licence window each time for nothing.
func convergeDemoMarker(
	ctx context.Context,
	client *sdk.Client,
	tracked trackedOrganization,
	slug string,
	input sdk.InstanceInput,
) error {
	if !tracked.DemoSandbox {
		return nil
	}

	existing, err := client.Instances.Get(ctx, slug)
	if err != nil {
		return fmt.Errorf("get existing instance %q: %w", slug, err)
	}
	var existingMetadata map[string]any
	if existing.Metadata != nil {
		existingMetadata = *existing.Metadata
	}
	if marked, ok := existingMetadata[demoMetadataKey].(bool); ok && marked {
		return nil
	}

	if err := client.Instances.Update(ctx, slug, input); err != nil {
		return fmt.Errorf("add the demo marker to instance %q: %w", slug, err)
	}
	slog.InfoContext(ctx, "added the demo marker to an existing instance", "instance", slug)

	return nil
}
