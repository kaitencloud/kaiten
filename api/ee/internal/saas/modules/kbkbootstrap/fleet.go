package kbkbootstrap

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	sdk "github.com/kaitencloud/sdk-go"
)

// This file registers a Kaiten installation that nobody onboarded.
//
// # Why the row has to exist, and why nothing creates it
//
// A Kaiten installation reports its usage against an instance slug, and that slug
// is the reporting organization's own internal id -- the fleet's reporter names it,
// KbK looks it up, and a create is gated on the entitlements the instance's licence
// grants. There is no registration handshake in either direction: a fleet never
// announces itself, and KbK never asks. Both sides simply derive the same UUID from
// the same Clerk organization id (externalid.DeriveOrganizationID, UUIDv5 under a
// fixed namespace), which is what makes the identifier reproducible without a
// lookup.
//
// The consequence is that the instance row is somebody's manual step. For a customer
// who signs up through the storefront it is saas-api's onboarding webhook: the fleet
// creates the instance under a placeholder slug and the webhook renames it to the
// derived one (internal/modules/onboarding). For an installation brought up by hand
// -- the standalone production and demo installations are both of these -- there is
// no webhook, no storefront and no placeholder. Nothing creates the row at all.
//
// # What its absence looks like
//
// Not like a missing row. The reporter holds a valid credential, reaches KbK, and is
// told the instance it names does not exist; the entitlement check cannot be
// answered, so it fails closed and every gated create in that installation answers
// 503 Entitlement.VerificationUnavailable. That is indistinguishable from a revoked
// or unpropagated credential from the outside, which is why this is a scripted
// command with a named slug rather than a paragraph in a runbook.
//
// # Its relationship to localfixture.go
//
// SeedLocalFixture solves the same problem for a local stack, and differs in the two
// ways that matter: it enumerates a fixed list of dev organizations, and it ASKS the
// Platform API for each id instead of deriving one, because a dev-seeded row carries
// a hand-written uuid that no derivation reproduces. Here the fleet's organization
// lives in the fleet's own database, which KbK cannot see, so deriving is the only
// option -- with OrganizationID as the escape hatch for an installation whose row
// predates the rule.

// defaultLicenseYears is how long a registered instance's licence window runs when
// the caller names no dates. Long enough not to expire during an evaluation, short
// enough that a forgotten installation eventually surfaces.
const defaultLicenseYears = 3

// ErrSlugHeldByAnotherInstance is returned when the derived slug already names an
// instance belonging to a different customer.
//
// A hard failure, for the same reason onboarding's ErrForeignInstance is: the slug is
// the name every metered write in that installation is attributed to, so adopting
// somebody else's row would re-point their usage with nothing downstream able to tell.
var ErrSlugHeldByAnotherInstance = errors.New("the derived slug already names another customer's instance")

// FleetRegistration names one installation to register, and is deliberately explicit
// about identity: an installation is identified by its Clerk organization, and every
// other field is descriptive.
type FleetRegistration struct {
	// ExternalOrganizationID is the id of the reporting organization in the
	// INSTALLATION's own identity provider -- its Clerk organization id, or
	// whatever its self-hosted IdP calls the organization. The instance slug is
	// derived from it.
	ExternalOrganizationID string

	// OrganizationID overrides the derivation with a literal internal id. Only for
	// an installation whose organization row predates JIT derivation and carries a
	// hand-written uuid; deriving for one of those produces a slug no report ever
	// names, which is the failure this command exists to prevent.
	OrganizationID string

	// CustomerName is the commercial customer the instance hangs off. Required:
	// an instance cannot be created without a customer id.
	CustomerName string

	// CustomerSlug addresses that customer. Defaults to a slug derived from the
	// instance's, so that a re-run finds the customer a previous run created.
	CustomerSlug string

	// ExternalCustomerID is the customer's id in whatever system of record the
	// operator keeps. Optional, and carried through untouched.
	ExternalCustomerID string

	// InstanceName and Description describe the installation in KbK's console.
	InstanceName string
	Description  string

	// LicenseSlug is the licence the instance is issued. Defaults to the licence
	// Licenses() marks as default, which is the same licence Configure created.
	LicenseSlug string

	// DeploymentZoneSlug places the instance in a declared zone. Optional -- Core
	// models it as optional -- and when set it must be one of the declared fleets.
	DeploymentZoneSlug string

	// StartLicenseDate and EndLicenseDate bound the licence window. Both default:
	// now, and defaultLicenseYears later.
	StartLicenseDate time.Time
	EndLicenseDate   time.Time

	// DemoSandbox stamps the instance with the metadata the demo-sandbox flag's
	// targeting rule matches, which is what makes GET /demo/status answer true for
	// that installation.
	DemoSandbox bool

	// Metadata carries free-form deployment facts -- version, region, whatever the
	// operator wants visible next to the instance. The organization id is added to
	// it here regardless, so that the derivation is auditable from the row itself.
	//
	// It was Platform until kaiten merged the two blobs into one: platform and
	// metadata were the same thing twice on the same row, and the API now refuses
	// the former outright rather than ignoring it.
	Metadata map[string]any

	// LifecycleStage stamps the instance's commercial stage. Defaults to ACTIVE.
	// Empty after defaulting means "leave whatever Core set", which is the honest
	// answer for an operator who does not know.
	LifecycleStage string
}

// FleetRegistrationResult is what the registration converged on, and exists so the
// command can print the slug: it is the value an operator has to be able to compare
// against what the reporter is sending.
type FleetRegistrationResult struct {
	InstanceSlug string
	CustomerSlug string
	CustomerID   string
	LicenseSlug  string
	LicenseID    string

	// InstanceCreated is false when the instance was already there. Both outcomes
	// are success -- a re-run of a partially completed registration is the normal
	// way this command is used a second time.
	InstanceCreated bool

	// CustomerCreated is false when the customer was already there.
	CustomerCreated bool
}

// RegisterFleetInstance creates the customer and instance rows an installation needs
// in order to report usage, under the slug its reporter will actually name.
//
// Safe to re-run. Both creates tolerate a conflict, the instance's conflict is
// checked against the customer that owns it rather than assumed, and the lifecycle
// PATCH sets a value rather than changing one.
func RegisterFleetInstance(
	ctx context.Context,
	client *sdk.Client,
	registration FleetRegistration,
	zones []Zone,
) (FleetRegistrationResult, error) {
	registration, err := registration.normalize()
	if err != nil {
		return FleetRegistrationResult{}, err
	}

	organizationID, err := registration.instanceSlug()
	if err != nil {
		return FleetRegistrationResult{}, err
	}

	// An explicit historical version remains an operator choice. The vendor
	// family aliases, including the default, resolve to Core's current version.
	if registration.LicenseSlug == BetaTesterLicenseSlug || registration.LicenseSlug == KaitenLicenseSlug {
		current, err := currentVendorLicense(ctx, client, registration.LicenseSlug)
		if err != nil {
			return FleetRegistrationResult{}, err
		}
		registration.LicenseSlug = deref(current.Slug)
	}

	license, err := client.Licenses.Get(ctx, registration.LicenseSlug)
	if err != nil {
		return FleetRegistrationResult{}, fmt.Errorf("get the %q license: %w", registration.LicenseSlug, err)
	}
	if license.Id == nil || *license.Id == "" {
		return FleetRegistrationResult{}, fmt.Errorf("the %q license carries no id", registration.LicenseSlug)
	}

	zoneID, err := resolveDeploymentZone(ctx, client, registration.DeploymentZoneSlug, zones)
	if err != nil {
		return FleetRegistrationResult{}, err
	}

	result := FleetRegistrationResult{
		InstanceSlug: organizationID,
		CustomerSlug: registration.CustomerSlug,
		LicenseSlug:  registration.LicenseSlug,
		LicenseID:    *license.Id,
	}

	result.CustomerID, result.CustomerCreated, err = ensureFleetCustomer(ctx, client, registration)
	if err != nil {
		return FleetRegistrationResult{}, err
	}

	result.InstanceCreated, err = ensureFleetInstance(ctx, client, registration, fleetInstanceRow{
		slug:       organizationID,
		customerID: result.CustomerID,
		licenseID:  *license.Id,
		zoneID:     zoneID,
	})
	if err != nil {
		return FleetRegistrationResult{}, err
	}

	if registration.LifecycleStage != "" {
		if err := client.Instances.UpdateLifecycleStage(ctx, organizationID, registration.LifecycleStage); err != nil {
			return FleetRegistrationResult{}, fmt.Errorf("set the lifecycle stage of instance %q: %w", organizationID, err)
		}
	}

	slog.InfoContext(ctx, "fleet instance registered",
		"instanceSlug", organizationID,
		"customerSlug", result.CustomerSlug,
		"license", result.LicenseSlug,
		"instanceCreated", result.InstanceCreated,
		"customerCreated", result.CustomerCreated,
	)

	return result, nil
}

// platformCustomerSlug addresses the customer the vendor's own organization hangs off.
const platformCustomerSlug = "kaiten"

// platformLicenseYears is the vendor instance's licence window. Not
// defaultLicenseYears: that one is short so that a forgotten installation surfaces,
// and the vendor's own organization is never forgotten -- an expired window on it
// would be every entitlement read about Kaiten going dark at once.
const platformLicenseYears = 100

// RegisterPlatformInstance registers the vendor's own organization in its own
// deployment: a Kaiten customer, and the instance that fronts the organization, on
// the Kaiten licence.
//
// The same registration as any installation's -- the instance is slugged with the
// organization's internal id, and every entitlement read about the organization
// resolves through it -- with the id given rather than derived, because Configure
// already holds it. Without this row, the vendor's organization is the one
// organization the deployment knows nothing about as a customer: every entitlement it
// is checked against reads as not granted.
//
// An existing KbK may already have that instance -- an operator gave the Kaiten
// organization one by hand, through register-fleet or the console, under whichever
// customer they picked. It is adopted, not refused and not duplicated: its slug is the
// Kaiten organization's own id, so it can only ever be the Kaiten organization's, and
// the check RegisterFleetInstance makes against another customer's instance -- which
// guards a fleet whose derived slug collided -- cannot apply. Its customer, its id and
// its usage are kept; assignVendorLicenses then puts it on the Kaiten licence.
func RegisterPlatformInstance(ctx context.Context, client *sdk.Client, platformOrganizationID uuid.UUID) (FleetRegistrationResult, error) {
	slug := platformOrganizationID.String()

	existing, err := client.Instances.Get(ctx, slug)
	switch {
	case err == nil:
		slog.InfoContext(ctx, "the Kaiten organization already has an instance, adopting it",
			"instanceSlug", slug, "customerSlug", deref(existing.CustomerSlug), "license", deref(existing.LicenseSlug))

		return FleetRegistrationResult{
			InstanceSlug: slug,
			CustomerSlug: deref(existing.CustomerSlug),
			CustomerID:   existing.CustomerId,
			LicenseSlug:  deref(existing.LicenseSlug),
			LicenseID:    existing.LicenseId,
		}, nil
	case !isAbsent(err):
		return FleetRegistrationResult{}, fmt.Errorf("look up the Kaiten organization's instance %q: %w", slug, err)
	}

	vendors, err := resolveVendorLicenses(ctx, client)
	if err != nil {
		return FleetRegistrationResult{}, err
	}
	var licenseSlug string
	for _, vendor := range vendors {
		if vendor.declaration.Slug == KaitenLicenseSlug {
			licenseSlug = deref(vendor.current.Slug)
		}
	}
	if licenseSlug == "" {
		return FleetRegistrationResult{}, fmt.Errorf("the Kaiten vendor family has no current licence")
	}

	// No fleet inventory: the vendor's instance names no deployment zone, so there
	// is no zone slug to check against one.
	return RegisterFleetInstance(ctx, client, FleetRegistration{
		OrganizationID: platformOrganizationID.String(),
		CustomerName:   "Kaiten",
		CustomerSlug:   platformCustomerSlug,
		InstanceName:   "Kaiten",
		Description:    "Kaiten's own organization, licensed like any customer",
		LicenseSlug:    licenseSlug,
		EndLicenseDate: time.Now().UTC().AddDate(platformLicenseYears, 0, 0),
	}, nil)
}

// normalize fills the defaults and rejects what cannot be defaulted, so that every
// step below reads a complete registration.
func (r FleetRegistration) normalize() (FleetRegistration, error) {
	r.ExternalOrganizationID = strings.TrimSpace(r.ExternalOrganizationID)
	r.OrganizationID = strings.TrimSpace(r.OrganizationID)
	r.CustomerName = strings.TrimSpace(r.CustomerName)
	r.CustomerSlug = strings.TrimSpace(r.CustomerSlug)
	r.ExternalCustomerID = strings.TrimSpace(r.ExternalCustomerID)
	r.InstanceName = strings.TrimSpace(r.InstanceName)
	r.Description = strings.TrimSpace(r.Description)
	r.LicenseSlug = strings.TrimSpace(r.LicenseSlug)
	r.DeploymentZoneSlug = strings.TrimSpace(r.DeploymentZoneSlug)
	r.LifecycleStage = strings.TrimSpace(r.LifecycleStage)

	if r.ExternalOrganizationID == "" && r.OrganizationID == "" {
		return FleetRegistration{}, errors.New(
			"an installation is identified by its external organization id (or, for a row that predates derivation, a literal organization id)")
	}
	if r.CustomerName == "" {
		return FleetRegistration{}, errors.New("a customer name is required: an instance is created with a customer's id")
	}

	if r.LicenseSlug == "" {
		defaultLicense, err := defaultLicenseSlug()
		if err != nil {
			return FleetRegistration{}, err
		}
		r.LicenseSlug = defaultLicense
	}

	if r.LifecycleStage == "" {
		r.LifecycleStage = activeLifecycleStage
	}

	if r.StartLicenseDate.IsZero() {
		r.StartLicenseDate = time.Now().UTC()
	}
	if r.EndLicenseDate.IsZero() {
		r.EndLicenseDate = r.StartLicenseDate.AddDate(defaultLicenseYears, 0, 0)
	}
	if !r.EndLicenseDate.After(r.StartLicenseDate) {
		return FleetRegistration{}, fmt.Errorf("the licence window ends (%s) before it starts (%s)",
			r.EndLicenseDate.Format(time.RFC3339), r.StartLicenseDate.Format(time.RFC3339))
	}

	slug, err := r.instanceSlug()
	if err != nil {
		return FleetRegistration{}, err
	}

	if r.CustomerSlug == "" {
		// Derived from the instance's slug rather than from the customer's name, so
		// that a re-run reaches the same customer even if the name was retyped, and
		// so that two customers with the same name do not collide on it.
		r.CustomerSlug = "fleet-" + slug
	}
	if r.InstanceName == "" {
		r.InstanceName = r.CustomerName + " Kaiten"
	}
	if r.Description == "" {
		r.Description = "Self-managed Kaiten installation for " + r.CustomerName
	}

	return r, nil
}

// instanceSlug is the slug the installation's reporter will name: the reporting
// organization's internal id, derived from its external one.
func (r FleetRegistration) instanceSlug() (string, error) {
	if r.OrganizationID != "" {
		return r.OrganizationID, nil
	}

	derived := externalid.DeriveOrganizationID(r.ExternalOrganizationID).String()
	if derived == "" {
		return "", fmt.Errorf("deriving an organization id from %q produced nothing", r.ExternalOrganizationID)
	}

	return derived, nil
}

// defaultLicenseSlug is the licence an instance is issued when the operator names
// none: the one Licenses() marks as default, so this command and Configure cannot
// disagree about which licence exists.
func defaultLicenseSlug() (string, error) {
	for _, license := range licenses {
		if license.IsDefault {
			return license.Slug, nil
		}
	}

	return "", errors.New("no licence is marked as default, so there is nothing to issue an instance")
}

// resolveDeploymentZone turns a zone slug into the id an instance carries, and
// refuses a slug this deployment does not declare.
//
// Checked against the declared fleets before Core is asked, because Core would answer 404 for
// both a typo and a zone that was never created, and only the first of those is
// something the operator can fix by retyping.
func resolveDeploymentZone(ctx context.Context, client *sdk.Client, zoneSlug string, zones []Zone) (*string, error) {
	if zoneSlug == "" {
		return nil, nil
	}

	declared := make([]string, 0, len(zones))
	found := false
	for _, zone := range zones {
		declared = append(declared, zone.Slug)
		if zone.Slug == zoneSlug {
			found = true
		}
	}
	if !found {
		return nil, fmt.Errorf("deployment zone %q is not declared by this deployment, expected one of: %s",
			zoneSlug, strings.Join(declared, ", "))
	}

	zone, err := client.DeploymentZones.Get(ctx, zoneSlug)
	if err != nil {
		return nil, fmt.Errorf("get deployment zone %q: %w", zoneSlug, err)
	}
	if zone.Id == nil || *zone.Id == "" {
		return nil, fmt.Errorf("deployment zone %q carries no id", zoneSlug)
	}

	return zone.Id, nil
}

// ensureFleetCustomer creates the customer the instance hangs off and returns its id.
//
// The id is read back on a conflict for the same reason ensureTrackedCustomer does
// it: an instance is created with its customer's id, not its slug, so the value a
// re-run needs is not the value it sent.
func ensureFleetCustomer(
	ctx context.Context,
	client *sdk.Client,
	registration FleetRegistration,
) (string, bool, error) {
	input := sdk.CustomerInput{
		Name: registration.CustomerName,
		Slug: ptrTo(registration.CustomerSlug),
	}
	if registration.ExternalCustomerID != "" {
		input.ExternalCustomerID = ptrTo(registration.ExternalCustomerID)
	}

	created := true
	customer, err := client.Customers.Create(ctx, input)
	switch {
	case err == nil:
	case isAlreadyPresent(err):
		created = false
		customer, err = client.Customers.Get(ctx, registration.CustomerSlug)
		if err != nil {
			return "", false, fmt.Errorf("get existing customer %q: %w", registration.CustomerSlug, err)
		}
	default:
		return "", false, fmt.Errorf("create customer %q: %w", registration.CustomerSlug, err)
	}

	if customer.Id == nil || *customer.Id == "" {
		return "", false, fmt.Errorf("customer %q carries no id", registration.CustomerSlug)
	}

	return *customer.Id, created, nil
}

// fleetInstanceRow is the resolved ids an instance create needs, grouped so the
// create is one argument rather than four positional strings that are easy to swap.
type fleetInstanceRow struct {
	slug       string
	customerID string
	licenseID  string
	zoneID     *string
}

// ensureFleetInstance creates the instance under the derived slug, and on a conflict
// checks who holds it.
//
// The check is the point. A 409 here means the slug is taken, and there are two ways
// that happens: this same registration ran before (converge, nothing to do), or the
// slug names an instance under a different customer. The second one cannot be treated
// as convergence -- Update would rewrite that instance's licence, zone and metadata,
// and its usage would start being attributed under this registration's customer.
func ensureFleetInstance(
	ctx context.Context,
	client *sdk.Client,
	registration FleetRegistration,
	row fleetInstanceRow,
) (bool, error) {
	metadata := map[string]any{}
	for key, value := range registration.Metadata {
		metadata[key] = value
	}
	// Written regardless of what the operator passed: the slug is a derived value,
	// and the row should record what it was derived from so that a mismatch between
	// it and what the reporter sends is diagnosable from the console.
	metadata["organizationId"] = row.slug
	metadata["type"] = "self-managed"
	if registration.ExternalOrganizationID != "" {
		metadata["externalOrganizationId"] = registration.ExternalOrganizationID
	}

	input := sdk.InstanceInput{
		Name:             registration.InstanceName,
		Description:      registration.Description,
		CustomerID:       row.customerID,
		LicenseID:        row.licenseID,
		DeploymentZoneID: row.zoneID,
		Metadata:         metadata,
		StartLicenseDate: registration.StartLicenseDate,
		EndLicenseDate:   registration.EndLicenseDate,
		Slug:             ptrTo(row.slug),
	}
	// Set INTO the map rather than over it. These keys used to live in two
	// separate blobs, so assigning a fresh one for the demo marker cost nothing;
	// now it would drop the organizationId this function just wrote, and the
	// derivation would stop being auditable from the row.
	if registration.DemoSandbox {
		metadata[demoMetadataKey] = true
	}

	_, err := client.Instances.Create(ctx, input)
	switch {
	case err == nil:
		return true, nil
	case isAlreadyPresent(err):
		if err := assertInstanceBelongsTo(ctx, client, row); err != nil {
			return false, err
		}

		slog.InfoContext(ctx, "instance already registered under its derived slug, nothing to create",
			"instanceSlug", row.slug)

		return false, nil
	default:
		return false, fmt.Errorf("create instance %q: %w", row.slug, err)
	}
}

// assertInstanceBelongsTo reads back the instance holding the slug and refuses to
// call the registration converged unless it belongs to this customer.
func assertInstanceBelongsTo(ctx context.Context, client *sdk.Client, row fleetInstanceRow) error {
	existing, err := client.Instances.Get(ctx, row.slug)
	if err != nil {
		return fmt.Errorf("the derived slug %q is taken but cannot be read back: %w", row.slug, err)
	}

	if holder := existing.CustomerId; holder != row.customerID {
		return fmt.Errorf("%w: slug %q belongs to customer %q, not to %q",
			ErrSlugHeldByAnotherInstance, row.slug, holder, row.customerID)
	}

	return nil
}
