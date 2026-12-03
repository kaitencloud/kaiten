package kbkbootstrap

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"reflect"
	"slices"

	sdk "github.com/kaitencloud/sdk-go"
)

// This file converges a deployment's entitlement catalog on Catalog(), its groups on
// Groups(), and the declared licences' grants on Licenses().
//
// # Replace, not merge
//
// The catalog is replaced, not merged with whatever the deployment holds: an
// entitlement Core holds that the catalog does not declare is deleted, grants first,
// whoever created it. That is the point of the step -- a release that changes the
// catalog lands in every deployment without anybody cleaning up by hand -- and it is
// why a commercial entitlement belongs in the catalog rather than in the console. The
// usage counted against a deleted entitlement goes with it: Core deletes an
// entitlement's usage with the entitlement.
//
// # In place where Core allows it, recreated where it does not
//
// Core updates an entitlement's presentation in place. Its type, its aggregation and
// its reset window it does not: the window is immutable once set, and the other two
// change what the stored usage means. An entitlement whose catalog entry differs on
// one of those is deleted and created again, which costs it its usage -- the same
// usage that, counted under the old definition, no longer means anything -- and its
// grants. The declared licences get theirs back from their declaration in the next
// step; a licence outside the declared families gets the hidden counters back, and
// any visible quota on the recreated entitlement is logged as missing for an
// operator to set again.
//
// # Every licence grants every hidden counter
//
// The catalog objects and the platform usage counters are unlimited on every licence,
// by definition of the catalog, and the gated ones fail a create closed when a licence
// does not grant them. So they are granted unlimited on every licence the deployment
// holds, the ones made by hand in the console included. The visible quotas are not:
// what a commercial licence allows is somebody's decision, and a licence missing one
// is logged rather than given a value nobody chose.
//
// Vendor families resolve to Core's current published version. Missing grants and
// bootstrap-managed capabilities converge there; existing non-capability contract
// drift is refused before writes. Version labels, defaults and economic fields
// are not rewritten. All non-current versions are retained, without grant or
// hidden-counter backfill. Catalog retirement refuses historical grants
// and otherwise follows Core's conflict guards.
// Other families keep their grants, apart from existing hidden-counter backfill.
// Voucher/add-on capabilities are always left to manual grants.

// convergeCatalog runs the whole convergence, in the order Core's references impose:
// groups before the entitlements naming them, entitlements before the grants attached
// to them, and the obsolete groups last, once nothing names them.
func convergeCatalog(ctx context.Context, client *sdk.Client) error {
	if err := convergeGroups(ctx, client); err != nil {
		return err
	}

	grants, err := readGrants(ctx, client)
	if err != nil {
		return err
	}

	if err := convergeEntitlements(ctx, client, grants); err != nil {
		return err
	}
	if err := convergeLicenses(ctx, client, grants); err != nil {
		return err
	}
	if err := grantHiddenCounters(ctx, client, grants); err != nil {
		return err
	}

	return pruneGroups(ctx, client)
}

// convergeGroups creates the declared groups that are missing and updates the ones
// whose name or description drifted.
func convergeGroups(ctx context.Context, client *sdk.Client) error {
	existing, err := client.EntitlementGroups.List(ctx)
	if err != nil {
		return fmt.Errorf("list entitlement groups: %w", err)
	}

	current := make(map[string]sdk.EntitlementGroup, len(existing))
	for _, group := range existing {
		current[deref(group.Slug)] = group
	}

	for _, group := range groups {
		input := sdk.EntitlementGroupInput{
			Name:        group.Name,
			Slug:        ptrTo(group.Slug),
			Description: ptrTo(group.Description),
		}

		held, ok := current[group.Slug]
		switch {
		case !ok:
			if _, err := client.EntitlementGroups.Create(ctx, input); err != nil && !isAlreadyPresent(err) {
				return fmt.Errorf("create entitlement group %q: %w", group.Slug, err)
			}
		case held.Name != group.Name || deref(held.Description) != group.Description:
			if err := client.EntitlementGroups.Update(ctx, group.Slug, input); err != nil {
				return fmt.Errorf("update entitlement group %q: %w", group.Slug, err)
			}
		}
	}

	slog.InfoContext(ctx, "entitlement groups configured", "count", len(groups))

	return nil
}

// pruneGroups deletes every group the catalog does not declare. Membership goes with
// a group, so this never touches an entitlement.
func pruneGroups(ctx context.Context, client *sdk.Client) error {
	existing, err := client.EntitlementGroups.List(ctx)
	if err != nil {
		return fmt.Errorf("list entitlement groups: %w", err)
	}

	declared := make(map[string]bool, len(groups))
	for _, group := range groups {
		declared[group.Slug] = true
	}

	for _, group := range existing {
		slug := deref(group.Slug)
		if declared[slug] {
			continue
		}
		if err := client.EntitlementGroups.Delete(ctx, slug); err != nil && !isAbsent(err) {
			return fmt.Errorf("delete obsolete entitlement group %q: %w", slug, err)
		}
		slog.InfoContext(ctx, "obsolete entitlement group deleted", "slug", slug)
	}

	return nil
}

// licenseGrants is what every licence in the deployment grants: licence slug, then
// entitlement slug. Read once, and kept current by the steps that change it, so that
// retiring an entitlement knows which grants hold it without asking again.
type licenseGrants struct {
	// order is the licence slugs in the order Core listed them, so every pass over
	// the grants -- and every request it makes -- is deterministic.
	order      []string
	grants     map[string]map[string]sdk.LicenseEntitlement
	historical map[string]bool
}

func readGrants(ctx context.Context, client *sdk.Client) (*licenseGrants, error) {
	held, err := client.Licenses.List(ctx)
	if err != nil {
		return nil, fmt.Errorf("list licenses: %w", err)
	}

	families, err := client.LicenseFamilies.List(ctx)
	if err != nil {
		return nil, fmt.Errorf("list licence families for grant preservation: %w", err)
	}
	historical, err := historicalLicenseSlugs(held, families)
	if err != nil {
		return nil, err
	}
	result := &licenseGrants{grants: make(map[string]map[string]sdk.LicenseEntitlement, len(held)), historical: historical}
	for _, license := range held {
		slug := deref(license.Slug)
		granted, err := client.Licenses.ListEntitlements(ctx, slug)
		if err != nil {
			return nil, fmt.Errorf("list the grants of license %q: %w", slug, err)
		}

		bySlug := make(map[string]sdk.LicenseEntitlement, len(granted))
		for _, grant := range granted {
			bySlug[deref(grant.EntitlementSlug)] = grant
		}

		result.order = append(result.order, slug)
		result.grants[slug] = bySlug
	}

	return result, nil
}

// of returns the grants of one licence, registering the licence if it is new.
func (g *licenseGrants) of(licenseSlug string) map[string]sdk.LicenseEntitlement {
	if _, ok := g.grants[licenseSlug]; !ok {
		g.order = append(g.order, licenseSlug)
		g.grants[licenseSlug] = map[string]sdk.LicenseEntitlement{}
	}

	return g.grants[licenseSlug]
}

// convergeEntitlements deletes the entitlements the catalog does not declare, then
// creates, recreates or updates each one it does.
func convergeEntitlements(ctx context.Context, client *sdk.Client, grants *licenseGrants) error {
	existing, err := client.Entitlements.List(ctx)
	if err != nil {
		return fmt.Errorf("list entitlements: %w", err)
	}

	declared := make(map[string]bool, len(catalog))
	for _, entitlement := range catalog {
		declared[entitlement.Slug] = true
	}

	current := make(map[string]sdk.Entitlement, len(existing))
	for _, entitlement := range existing {
		slug := deref(entitlement.Slug)
		if declared[slug] {
			current[slug] = entitlement
			continue
		}
		if err := retireEntitlement(ctx, client, grants, slug); err != nil {
			return err
		}
		slog.InfoContext(ctx, "obsolete entitlement deleted", "slug", slug)
	}

	for _, entitlement := range catalog {
		held, ok := current[entitlement.Slug]
		switch {
		case !ok:
			if _, err := client.Entitlements.Create(ctx, entitlementInput(entitlement)); err != nil && !isAlreadyPresent(err) {
				return fmt.Errorf("create entitlement %q: %w", entitlement.Slug, err)
			}
		case !definitionMatches(entitlement, held):
			if err := retireEntitlement(ctx, client, grants, entitlement.Slug); err != nil {
				return err
			}
			if _, err := client.Entitlements.Create(ctx, entitlementInput(entitlement)); err != nil {
				return fmt.Errorf("recreate entitlement %q: %w", entitlement.Slug, err)
			}
			slog.InfoContext(ctx, "entitlement recreated with its new definition", "slug", entitlement.Slug)
		case !presentationMatches(entitlement, held):
			if err := client.Entitlements.Update(ctx, entitlement.Slug, entitlementInput(entitlement)); err != nil {
				return fmt.Errorf("update entitlement %q: %w", entitlement.Slug, err)
			}
		}
	}

	slog.InfoContext(ctx, "entitlement catalog configured", "count", len(catalog))

	return nil
}

// retireEntitlement removes an entitlement from every licence that grants it, then
// deletes it. Core refuses to delete an entitlement a licence still grants, so the
// order is not a choice.
func retireEntitlement(ctx context.Context, client *sdk.Client, grants *licenseGrants, slug string) error {
	// Check all preserved holders before deleting even the first mutable grant.
	for _, licenseSlug := range grants.order {
		if _, held := grants.grants[licenseSlug][slug]; held && (grants.historical[licenseSlug] || slug == VouchersSlug || slug == AddonsSlug) {
			kind := "historical grant"
			if slug == VouchersSlug || slug == AddonsSlug {
				kind = "manually managed capability"
			}
			return fmt.Errorf("catalog retirement would change %s %q on %q: requires an explicit contract revision", kind, slug, licenseSlug)
		}
	}
	for _, licenseSlug := range grants.order {
		granted := grants.grants[licenseSlug]
		if _, ok := granted[slug]; !ok {
			continue
		}
		if err := client.Licenses.DeleteEntitlement(ctx, licenseSlug, slug); err != nil && !isAbsent(err) {
			return fmt.Errorf("remove entitlement %q from the %q license: %w", slug, licenseSlug, err)
		}
		delete(granted, slug)
	}

	if err := client.Entitlements.Delete(ctx, slug); err != nil && !isAbsent(err) {
		return fmt.Errorf("delete entitlement %q: %w", slug, err)
	}

	return nil
}

// definitionMatches compares what Core cannot change in place: the type, the
// aggregation, and the reset window.
func definitionMatches(entitlement Entitlement, held sdk.Entitlement) bool {
	want := entitlementInput(entitlement)

	if deref(want.Type) != deref(held.Type) {
		return false
	}
	// An entitlement Core holds without an aggregation method folds as SUM -- the
	// default it predates -- so that is what an absent one is compared as.
	heldAggregation := deref(held.AggregationMethod)
	if heldAggregation == "" && deref(held.Type) == numberEntitlementType {
		heldAggregation = sumAggregation
	}
	if deref(want.AggregationMethod) != heldAggregation {
		return false
	}

	return deref(want.ResetPeriod) == deref(held.ResetPeriod) && deref(want.ResetAnchor) == deref(held.ResetAnchor)
}

// presentationMatches compares everything an update can change.
func presentationMatches(entitlement Entitlement, held sdk.Entitlement) bool {
	want := entitlementInput(entitlement)

	heldGroups := []string{}
	if held.EntitlementGroups != nil {
		for _, group := range *held.EntitlementGroups {
			heldGroups = append(heldGroups, group.Slug)
		}
	}
	slices.Sort(heldGroups)

	return held.Name == want.Name &&
		deref(held.Description) == deref(want.Description) &&
		slices.Equal(heldGroups, want.GroupSlugs) &&
		deref(held.Icon) == deref(want.Icon) &&
		deref(held.UnitSingular) == deref(want.UnitSingular) &&
		deref(held.UnitPlural) == deref(want.UnitPlural) &&
		deref(held.UserFacing) == deref(want.UserFacing) &&
		deref(held.DisplayOrder) == deref(want.DisplayOrder) &&
		deref(held.WarningThresholdPercent) == deref(want.WarningThresholdPercent)
}

// Taken by address -- EntitlementInput holds pointers, and a constant has no address.
var (
	numberEntitlementType  = sdk.EntitlementType("NUMBER")
	configEntitlementType  = sdk.EntitlementType("CONFIG")
	booleanEntitlementType = sdk.EntitlementType("BOOLEAN")
	monthlyResetPeriod     = sdk.EntitlementResetPeriodMonth
	calendarResetAnchor    = sdk.EntitlementResetAnchorCalendar
)

// entitlementInput maps one catalog entry onto a create or update body. The
// presentation fields are sent only where the catalog curates them, so an absent icon
// or unit stays absent rather than becoming an empty label on a pricing page.
func entitlementInput(entitlement Entitlement) sdk.EntitlementInput {
	input := sdk.EntitlementInput{
		Name:        entitlement.Name,
		Slug:        ptrTo(entitlement.Slug),
		Description: ptrTo(entitlement.Description),
		GroupSlugs:  []string{entitlement.GroupSlug},
	}

	// Core refuses an aggregation method, a unit and a reset window on a CONFIG
	// ("aggregationMethod must be null when type is CONFIG"), and it is right to: a
	// term of the contract is stated, not accumulated.
	switch {
	case entitlement.IsConfig:
		input.Type = ptrTo(configEntitlementType)
	case entitlement.IsBoolean:
		// A capability is granted or not: no aggregation, unit or window either.
		input.Type = ptrTo(booleanEntitlementType)
	default:
		input.Type = ptrTo(numberEntitlementType)
		input.AggregationMethod = ptrTo(entitlement.Aggregation)
		// Core validates the unit labels as an all-or-none pair, so they travel together.
		if entitlement.UnitSingular != "" && entitlement.UnitPlural != "" {
			input.UnitSingular = ptrTo(entitlement.UnitSingular)
			input.UnitPlural = ptrTo(entitlement.UnitPlural)
		}
		if entitlement.Monthly {
			input.ResetPeriod = ptrTo(monthlyResetPeriod)
			input.ResetAnchor = ptrTo(calendarResetAnchor)
		}
		if entitlement.WarningThresholdPercent != 0 {
			input.WarningThresholdPercent = ptrTo(entitlement.WarningThresholdPercent)
		}
	}

	if entitlement.Icon != "" {
		input.Icon = ptrTo(entitlement.Icon)
	}
	if entitlement.IsUserFacing {
		input.UserFacing = ptrTo(true)
	}
	if entitlement.DisplayOrder != 0 {
		input.DisplayOrder = ptrTo(entitlement.DisplayOrder)
	}

	return input
}

// convergeLicenses creates each declared licence and sets every one of its grants to
// the value its declaration gives it.
func convergeLicenses(ctx context.Context, client *sdk.Client, grants *licenseGrants) error {
	vendors, err := resolveVendorLicenses(ctx, client)
	if err != nil {
		return err
	}
	for _, vendor := range vendors {
		if vendor.familyID == "" {
			if _, err := createLicense(ctx, client, grants, vendor.declaration); err != nil {
				return err
			}
			continue
		}
		wanted, err := vendor.declaration.Grants(catalog)
		if err != nil {
			return err
		}
		slug := deref(vendor.current.Slug)
		for _, grant := range wanted {
			if err := setGrant(ctx, client, slug, grants.of(slug), grant); err != nil {
				return err
			}
		}
	}
	return nil
}

// createLicense opens an absent vendor family. Existing families are never
// recreated: their history, prices and customer choices belong to Core.
func createLicense(ctx context.Context, client *sdk.Client, grants *licenseGrants, license License) (string, error) {
	created, err := client.Licenses.Create(ctx, sdk.LicenseInput{
		Name: license.Name, Slug: ptrTo(license.Slug), Description: license.Description,
		Type: license.Type, VersionName: ptrTo(license.VersionName), IsDefault: license.IsDefault,
	})
	if err != nil {
		return "", fmt.Errorf("create %q license: %w", license.Slug, err)
	}
	wanted, err := license.Grants(catalog)
	if err != nil {
		return "", err
	}
	for _, grant := range wanted {
		if err := setGrant(ctx, client, license.Slug, grants.of(license.Slug), grant); err != nil {
			return "", err
		}
	}
	return deref(created.Id), nil
}

// moveInstance puts an instance on another licence and changes nothing else about
// it. Core's update replaces the whole row, so every field is sent back as read.
func moveInstance(ctx context.Context, client *sdk.Client, instance sdk.Instance, licenseID string) error {
	input := sdk.InstanceInput{
		Name:             instance.Name,
		Description:      instance.Description,
		CustomerID:       instance.CustomerId,
		LicenseID:        licenseID,
		DeploymentZoneID: instance.DeploymentZoneId,
		Metadata:         deref(instance.Metadata),
		StartLicenseDate: instance.StartLicenseDate,
		EndLicenseDate:   instance.EndLicenseDate,
		Slug:             instance.Slug,
	}
	if input.Metadata == nil {
		input.Metadata = map[string]any{}
	}

	if err := client.Instances.Update(ctx, deref(instance.Slug), input); err != nil {
		return fmt.Errorf("move instance %q onto license %q: %w", deref(instance.Slug), licenseID, err)
	}

	return nil
}

// grantHiddenCounters backfills hidden counters on current versions only,
// never historical contracts. It logs missing visible quotas on
// versions made in the console.
func grantHiddenCounters(ctx context.Context, client *sdk.Client, grants *licenseGrants) error {
	for _, licenseSlug := range grants.order {
		if grants.historical[licenseSlug] {
			continue
		}
		held := grants.grants[licenseSlug]

		missing := []string{}
		for _, entitlement := range catalog {
			if _, ok := held[entitlement.Slug]; ok || entitlement.IsConfig || entitlement.IsBoolean {
				continue
			}
			if entitlement.IsUserFacing {
				missing = append(missing, entitlement.Slug)
				continue
			}

			grant := LicenseGrant{EntitlementSlug: entitlement.Slug, Threshold: unlimitedThreshold}
			if err := setGrant(ctx, client, licenseSlug, held, grant); err != nil {
				return err
			}
		}

		if len(missing) > 0 {
			slog.WarnContext(ctx, "license grants none of these quotas: every create gated on one fails closed for its instances until it does",
				"license", licenseSlug, "quotas", missing)
		}
	}

	return nil
}

// setGrant brings one grant to its wanted value: associated when absent, updated when
// it differs, left alone when it matches.
func setGrant(ctx context.Context, client *sdk.Client, licenseSlug string, held map[string]sdk.LicenseEntitlement, grant LicenseGrant) error {
	value, err := licenseValue(grant)
	if err != nil {
		return fmt.Errorf("build the value granting %q on the %q license: %w", grant.EntitlementSlug, licenseSlug, err)
	}

	current, ok := held[grant.EntitlementSlug]
	switch {
	case !ok:
		err = client.Licenses.AssociateEntitlement(ctx, licenseSlug, grant.EntitlementSlug, value)
		if err != nil {
			if !isAlreadyPresent(err) {
				return fmt.Errorf("grant entitlement %q on the %q license: %w", grant.EntitlementSlug, licenseSlug, err)
			}
			// 409 also means a billed version is frozen, not just that the
			// grant exists. A concurrent association is harmless ONLY when
			// Core now holds exactly the requested grant.
			actual, readErr := client.Licenses.ListEntitlements(ctx, licenseSlug)
			if readErr != nil {
				return fmt.Errorf("verify conflicting grant %q on the %q license: %w", grant.EntitlementSlug, licenseSlug, readErr)
			}
			for _, observed := range actual {
				if deref(observed.EntitlementSlug) == grant.EntitlementSlug && grantMatches(grant, observed) {
					held[grant.EntitlementSlug] = observed

					return nil
				}
			}
			return fmt.Errorf("grant entitlement %q on the %q license: conflict without a matching stored grant: %w", grant.EntitlementSlug, licenseSlug, err)
		}
	case !grantMatches(grant, current):
		if err := client.Licenses.UpdateEntitlement(ctx, licenseSlug, grant.EntitlementSlug, value); err != nil {
			return fmt.Errorf("update entitlement %q on the %q license: %w", grant.EntitlementSlug, licenseSlug, err)
		}
	default:
		return nil
	}

	held[grant.EntitlementSlug] = sdk.LicenseEntitlement{EntitlementSlug: ptrTo(grant.EntitlementSlug), Value: value}

	return nil
}

// grantMatches compares a wanted grant with the one Core holds, through the same
// JSON both travel as: a contract term written with an int and read back as a
// float64 is the same term.
func grantMatches(grant LicenseGrant, held sdk.LicenseEntitlement) bool {
	if grant.IsBoolean {
		value, err := held.Value.AsBooleanEntitlementValue()

		return err == nil && value.Value == grant.Enabled
	}
	if grant.IsConfig {
		value, err := held.Value.AsConfigEntitlementValue()
		if err != nil {
			return false
		}

		return reflect.DeepEqual(normalizeJSON(grant.Config), normalizeJSON(value.Value))
	}

	value, err := held.Value.AsNumberEntitlementValue()

	return err == nil && value.Value == grant.Threshold
}

func normalizeJSON(value map[string]any) any {
	encoded, err := json.Marshal(value)
	if err != nil {
		return value
	}

	var decoded any
	if err := json.Unmarshal(encoded, &decoded); err != nil {
		return value
	}

	return decoded
}

func licenseValue(grant LicenseGrant) (sdk.LicenseEntitlementValue, error) {
	if grant.IsBoolean {
		return sdk.BooleanLicenseValue(grant.Enabled)
	}
	if grant.IsConfig {
		return sdk.ConfigLicenseValue(grant.Config)
	}

	return sdk.NumberLicenseValue(grant.Threshold)
}
