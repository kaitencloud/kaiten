// Package kbkbootstrap creates the Kaiten-by-Kaiten dogfooding configuration inside
// a Kaiten deployment, entirely over Kaiten's public REST API with sdk-go.
//
// None of it belongs in kaiten's own repository: an OSS operator installs that
// repository and never runs any of this, and none of it is anything Core knows
// about -- the deployment zones name Kaiten's own fleets, the feature flags gate
// Kaiten's own product decisions, and the licence is the one the vendor grants
// itself. It lives here, and it draws the same line everything else here draws:
// saas-api creates configuration over HTTP and never touches Kaiten's database.
//
// # The slugs are Core's, the presentation is ours
//
// An entitlement slug is a name both sides have to agree on: this package creates
// the row, and Core gates a create on it. So the slugs are not redeclared here --
// catalog.go aliases them from kaiten/api/pkg/dogfooding, which Core publishes for
// exactly this, and the compiler is what keeps the two in agreement.
//
// What this package does own is everything a slug does not say: the display name,
// the description, the icon, the unit, the ordering, the reset window, and which group
// an entitlement belongs to. That is presentation of the vendor's own commercial packaging, it
// changes on a different schedule from the gates, and Core has no use for it.
//
// The remaining risk is a slug Core gates on that this catalog never creates -- an
// alias proves each entry names a real slug, not that every slug has an entry -- and
// catalog_test.go closes it by asserting the two sets match exactly. Getting that
// wrong is loud rather than silent in production too: a missing gated counter makes
// every gated create in every fleet fail closed with a 503 once reporting is on.
// There is no state in which it quietly stops metering.
//
// # The catalog converges, everything else is created once
//
// Zones and feature flags are created when absent and left alone when present: an
// operator may have edited a flag's targeting in the console, and a re-run must not
// undo it. A 409 on those creates is read as "already present" by status alone, which
// is safe because every create sends an explicit slug -- a 409 is a collision with
// the row a previous run created.
//
// The entitlement catalog is different. It is this package's to define, every fleet
// gates and reports against it, and a deployment holding last release's catalog is a
// deployment metering against slugs nobody reports any more. So bootstrap converges
// it on Catalog() every run (converge.go): it creates what is missing, updates what
// drifted, recreates what cannot be updated in place, and deletes every entitlement
// and group the catalog no longer declares, grants first. A run against a deployment
// that already matches writes nothing.
//
// Semantic conflicts are not evidence of convergence: an association conflict
// requires a fresh matching-grant read, and a deletion fallback accepts only
// DeleteLicense.InUseConflict, never a grant-deletion or unknown conflict.
package kbkbootstrap

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"

	"github.com/google/uuid"
	sdk "github.com/kaitencloud/sdk-go"
)

// Configure creates the vendor's own configuration in the Kaiten deployment client
// points at: one deployment zone per reporting installation, the entitlement catalog
// and its groups, the declared licences with their grants, the two product feature
// flags -- and, last, the vendor's own organization as an instance on the Kaiten
// licence.
//
// platformOrganizationID is the organization all of this belongs to. It is what the
// is-kaiten flag targets and the slug of the instance that fronts it, which is why it
// is a parameter rather than something this package could derive: the organization
// is identity-provider-backed, so its id follows from a Clerk id nobody can predict.
//
// # Why the vendor's instance is last
//
// The vendor's organization is a customer of its own deployment: anything that asks
// the KbK about it -- saas-api counting the webhook events it publishes -- finds it
// as an instance, on a licence, like any customer. That instance cannot be created
// before the licence it is issued, and the licence cannot grant an
// entitlement that does not exist yet, so the order is the catalog, the licences,
// then the instance. None of it is gated on the instance existing: the deployment
// this runs against reports to nothing (its own reporter is off), so its creates are
// never metered and there is no chicken to wait for.
//
// Vendor declarations and existing hidden-counter provisioning are managed here.
// Voucher/add-on grants remain manual; historical contracts are never backfilled.
//
// Safe to call repeatedly: see the package comment for what a re-run changes.
func Configure(ctx context.Context, client *sdk.Client, platformOrganizationID uuid.UUID, zones []Zone) error {
	if platformOrganizationID == uuid.Nil {
		return errors.New("platform organization id is required")
	}

	// Checked before the first write, not when the loop reaches it: a licence set
	// that cannot be granted should fail while nothing has been written yet.
	if err := validateLicenseSet(licenses, catalog); err != nil {
		return err
	}

	if err := requireMutableBootstrapGrants(ctx, client); err != nil {
		return err
	}

	if err := configureZones(ctx, client, zones); err != nil {
		return err
	}
	if err := convergeCatalog(ctx, client); err != nil {
		return err
	}
	if err := configureFeatureFlags(ctx, client, platformOrganizationID); err != nil {
		return err
	}
	if _, err := RegisterPlatformInstance(ctx, client, platformOrganizationID); err != nil {
		return err
	}

	return assignVendorLicenses(ctx, client, platformOrganizationID)
}

// assignVendorLicenses puts the vendor's two licences where they belong: the Kaiten
// licence on the Kaiten organization's instance and on nothing else, and every other
// instance that held it on Beta tester.
//
// Holders already in the correct family keep their contract-equivalent version;
// Explicit contract transitions, not bootstrap PUTs, move billed references. Never
// flatten historically different same-family contracts onto the current default.
// Beta tester and Kaiten grant the same declared thing; what separates them is who holds
// them. Registration creates the Kaiten instance on the Kaiten licence, but an
// instance registered before that rule -- on Beta tester, by hand -- keeps the licence
// it was created on, and a customer put on the Kaiten licence by hand would be one
// nothing else moves.
func assignVendorLicenses(ctx context.Context, client *sdk.Client, platformOrganizationID uuid.UUID) error {
	vendors, err := resolveVendorLicenses(ctx, client)
	if err != nil {
		return err
	}
	var kaiten, beta sdk.License
	onVendor := map[string]string{}
	currentVersions := map[string]bool{}
	for _, vendor := range vendors {
		if vendor.familyID == "" {
			return fmt.Errorf("vendor family %q is absent after configuration", vendor.declaration.Slug)
		}
		if vendor.declaration.Slug == KaitenLicenseSlug {
			kaiten = vendor.current
		} else {
			beta = vendor.current
		}
		currentVersions[deref(vendor.current.Id)] = true
		for _, version := range vendor.versions {
			onVendor[deref(version.Id)] = vendor.declaration.Slug
		}
	}

	instances, err := client.Instances.List(ctx, nil)
	if err != nil {
		return fmt.Errorf("list instances: %w", err)
	}

	for _, instance := range instances {
		own := deref(instance.Slug) == platformOrganizationID.String()
		onKaiten := onVendor[instance.LicenseId] == KaitenLicenseSlug

		needsFamilyMove := (own && !onKaiten) || (!own && onKaiten)
		if needsFamilyMove && (onVendor[instance.LicenseId] == "" || !currentVersions[instance.LicenseId]) {
			return fmt.Errorf("historical vendor contract requires an explicitly approved cross-family transition, not bootstrap reassignment")
		}
		switch {
		case own && !onKaiten:
			if err := moveInstance(ctx, client, instance, deref(kaiten.Id)); err != nil {
				return err
			}
			slog.InfoContext(ctx, "the Kaiten organization's instance moved onto the Kaiten license",
				"instance", deref(instance.Slug), "from", deref(instance.LicenseSlug))
		case !own && onKaiten:
			if err := moveInstance(ctx, client, instance, deref(beta.Id)); err != nil {
				return err
			}
			slog.InfoContext(ctx, "instance assigned to the current Beta tester licence",
				"instance", deref(instance.Slug), "to", BetaTesterLicenseSlug)
		}
	}

	return nil
}

func configureZones(ctx context.Context, client *sdk.Client, zones []Zone) error {
	for _, zone := range zones {
		_, err := client.DeploymentZones.Create(ctx, sdk.DeploymentZoneInput{
			Name:        zone.Name,
			Slug:        ptrTo(zone.Slug),
			Type:        zone.Type,
			Description: zone.Description,
			// No metadata: Core validates a zone's metadata against the
			// organization's declared MetadataField schemas, and this
			// organization declares none.
		})
		if err != nil && !isAlreadyPresent(err) {
			return fmt.Errorf("create deployment zone %q: %w", zone.Slug, err)
		}
	}

	slog.InfoContext(ctx, "deployment zones configured", "count", len(zones))

	return nil
}

// isAlreadyPresent recognizes a create conflict. It is not sufficient proof
// that a grant has the desired value or that deletion failed on a reference.
func isAlreadyPresent(err error) bool {
	return hasStatus(err, http.StatusConflict)
}

// isAbsent reports whether err is Core saying the resource does not exist.
func isAbsent(err error) bool {
	return hasStatus(err, http.StatusNotFound)
}

func hasStatus(err error, status int) bool {
	var apiErr *sdk.Error
	if !errors.As(err, &apiErr) {
		return false
	}

	return apiErr.StatusCode == status
}

// ptrTo returns a pointer to value. sdk-go's optional fields are pointers and the
// difference between nil and a zero value is load-bearing in several of them, so
// this is only ever used where a value is genuinely meant to be sent.
func ptrTo[T any](value T) *T {
	return &value
}
