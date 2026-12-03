package kbkbootstrap

import (
	"context"
	"errors"
	"fmt"
	"net/http"

	sdk "github.com/kaitencloud/sdk-go"
)

// Core freezes a version's grants while a TRIAL/ACTIVE/PAST_DUE subscription
// holds one of its prices, including a scheduled plan-change price. Refuse that
// unsupported backfill before Configure writes anything; explicit contract/version
// changes must respect the ordinary frozen-version guards.
// Matching grants require no mutation and no billing inspection. Include missing
// hidden counters too: the existing bootstrap backfills them on every licence.
func requireMutableBootstrapGrants(ctx context.Context, client *sdk.Client) error {
	// Existing hidden-counter provisioning and vendor grants retain their
	// preflight. Voucher/add-on grant values are never converged here.
	versions, err := client.Licenses.List(ctx)
	if err != nil {
		return fmt.Errorf("preflight bootstrap licence inventory: %w", err)
	}
	families, err := client.LicenseFamilies.List(ctx)
	if err != nil {
		return fmt.Errorf("preflight historical licence families: %w", err)
	}
	historical, err := historicalLicenseSlugs(versions, families)
	if err != nil {
		return err
	}
	vendors, err := resolveVendorLicenses(ctx, client)
	if err != nil {
		return err
	}
	vendorCurrent := map[string]License{}
	for _, vendor := range vendors {
		if vendor.familyID == "" {
			continue
		}
		vendorCurrent[deref(vendor.current.Slug)] = vendor.declaration
	}
	var candidates []string
	seen := map[string]bool{}
	for _, version := range versions {
		slug := deref(version.Slug)
		if slug == "" {
			return fmt.Errorf("preflight bootstrap licence inventory: version slug unavailable")
		}
		if !seen[slug] {
			candidates = append(candidates, slug)
			seen[slug] = true
		}
	}
	// Catalog retirement would remove historical grants too. Refuse it rather
	// than letting catalog convergence discard a preserved contract.
	retiring := map[string]bool{}
	entitlements, err := client.Entitlements.List(ctx)
	if err != nil {
		return fmt.Errorf("preflight bootstrap catalog: %w", err)
	}
	for _, held := range entitlements {
		slug := deref(held.Slug)
		retiring[slug] = true
		for _, declared := range catalog {
			if declared.Slug == slug && definitionMatches(declared, held) {
				retiring[slug] = false
			}
		}
	}
	var mutations []string
	for _, versionSlug := range candidates {
		held, err := client.Licenses.ListEntitlements(ctx, versionSlug)
		if err != nil {
			return fmt.Errorf("preflight bootstrap grants on %q: %w", versionSlug, err)
		}
		bySlug := map[string]sdk.LicenseEntitlement{}
		for _, grant := range held {
			slug := deref(grant.EntitlementSlug)
			if historical[versionSlug] && retiring[slug] {
				return fmt.Errorf("catalog retirement would change historical grant %q on %q: requires an explicit contract revision", slug, versionSlug)
			}
			if retiring[slug] && (slug == VouchersSlug || slug == AddonsSlug) {
				return fmt.Errorf("catalog retirement would change manually managed capability %q on %q", slug, versionSlug)
			}
			bySlug[slug] = grant
		}
		var wanted []LicenseGrant
		// Historical vendor versions retain the existing hidden-counter safety check.
		// Missing voucher/add-on grants are deliberately not bootstrap mutations.
		// The current vendor versions converge their declaration even
		// independently of manual voucher/add-on grants. They can be billed too; COMMUNITY is
		// not an exemption from Core's frozen-grant guard.
		if declared, current := vendorCurrent[versionSlug]; current {
			grants, err := declared.Grants(catalog)
			if err != nil {
				return fmt.Errorf("preflight vendor grants on %q: %w", versionSlug, err)
			}
			wanted = append(wanted, grants...)
		}
		needsMutation := false
		for slug := range bySlug {
			if retiring[slug] {
				needsMutation = true // retirement/recreation deletes even matching grants
			}
		}
		for _, grant := range wanted {
			current, exists := bySlug[grant.EntitlementSlug]
			if exists && !grantMatches(grant, current) && vendorCurrent[versionSlug].Slug != "" &&
				grant.EntitlementSlug != VouchersSlug && grant.EntitlementSlug != AddonsSlug &&
				sameGrantKind(grant, current) {
				return fmt.Errorf("vendor current version %q has unsupported grant drift on %q: requires an explicit contract revision", versionSlug, grant.EntitlementSlug)
			}
			if !exists || !grantMatches(grant, current) {
				needsMutation = true
			}
		}
		for _, entitlement := range catalog {
			if needsMutation {
				break
			}
			if entitlement.IsUserFacing || entitlement.IsConfig || entitlement.IsBoolean {
				continue
			}
			_, found := bySlug[entitlement.Slug]
			needsMutation = !found
		}
		if needsMutation {
			mutations = append(mutations, versionSlug)
		}
	}
	// Historical candidates are evidence-only: missing capabilities/counters
	// still block a billed reference, but convergence never rewrites their grants.
	if len(mutations) == 0 {
		return nil
	}

	// Price has no licence ID on the wire. Membership comes from listing each
	// version's prices, WITHOUT filters: deprecated prices can still be billed.
	priceVersions := map[string]string{}
	for _, versionSlug := range mutations {
		prices, err := client.Billing.LicensePrices.List(ctx, versionSlug, nil)
		if err != nil {
			return fmt.Errorf("preflight bootstrap prices on %q: %w", versionSlug, err)
		}
		if prices == nil {
			return fmt.Errorf("preflight bootstrap prices on %q: price inventory unavailable", versionSlug)
		}
		for _, price := range prices {
			if deref(price.Id) == "" {
				return fmt.Errorf("preflight bootstrap prices on %q: price id unavailable", versionSlug)
			}
			if version, exists := priceVersions[*price.Id]; exists && version != versionSlug {
				return fmt.Errorf("preflight bootstrap prices: price %q belongs to multiple versions", *price.Id)
			}
			priceVersions[*price.Id] = versionSlug
		}
	}
	// A version with no prices cannot be billed by Core's VersionIsBilled rule.
	if len(priceVersions) == 0 {
		return nil
	}

	// Inspect ALL instances, not only ones currently on a selected licence:
	// their base or scheduled price can freeze a different version.
	instances, err := client.Instances.List(ctx, &sdk.InstancesListOptions{IncludeDeleted: true})
	if err != nil {
		return fmt.Errorf("preflight commercial subscription inventory: %w", err)
	}
	for _, instance := range instances {
		if deref(instance.Slug) == "" {
			return fmt.Errorf("preflight commercial subscriptions: instance slug unavailable")
		}
		billing, err := client.Billing.Subscriptions.Get(ctx, *instance.Slug)
		if err != nil {
			var apiErr *sdk.Error
			// Accept ONLY the documented absence of a subscription on an
			// instance just listed; an unavailable endpoint's 404 is not proof.
			if errors.As(err, &apiErr) && apiErr.StatusCode == http.StatusNotFound && apiErr.Code == "GetInstanceBilling.NotFound" {
				continue
			}
			return fmt.Errorf("preflight commercial subscription: %w", err)
		}
		switch billing.Status {
		case "CANCELED", "INCOMPLETE":
			continue
		case "TRIAL", "ACTIVE", "PAST_DUE":
		default:
			return fmt.Errorf("preflight commercial subscription: status unavailable or unsupported")
		}
		priceIDs := []string{deref(billing.BasePrice.Id)}
		if billing.ScheduledChange != nil {
			priceIDs = append(priceIDs, deref(billing.ScheduledChange.Price.Id))
		}
		for _, priceID := range priceIDs {
			if priceID == "" {
				return fmt.Errorf("preflight commercial subscription: base or scheduled price id unavailable")
			}
			if version, billed := priceVersions[priceID]; billed {
				return fmt.Errorf("bootstrap grant backfill on %q requires a grant mutation on a billed version (%s): publish a new version and explicitly migrate subscriptions before rollout", version, billing.Status)
			}
		}
	}

	return nil
}

// A catalog type transition is handled by catalog convergence; changing an
// existing term of the same type is not a capability-only revision.
func sameGrantKind(grant LicenseGrant, held sdk.LicenseEntitlement) bool {
	if grant.IsBoolean {
		value, err := held.Value.AsBooleanEntitlementValue()
		return err == nil && string(value.Type) == "boolean"
	}
	if grant.IsConfig {
		value, err := held.Value.AsConfigEntitlementValue()
		return err == nil && string(value.Type) == "object"
	}
	value, err := held.Value.AsNumberEntitlementValue()
	return err == nil && string(value.Type) == "number"
}
