// Package seed creates the Kaiten Sushi Shop demo dataset for a trial/demo
// org, using the same Core operations as the public API. The caller creates
// (or takes over) the Ops Team service account and mints its token. Every later
// Seed call uses that token, so domain data is attributed to Ops Team.
// Reset still runs as the caller: removing the demo is that person's act.
//
// This is saas-api's own independent implementation of the dataset kaiten's
// internal/seeder/profiles/demo seeds directly against its database. The two
// intentionally do not share code: each is free to grow fixtures the other
// has no use for (stress-test volume in the OSS profile, SaaS-only entities
// here) without either having to stay generic enough to serve both. What
// both create is the same, value for value: data.go transcribes the OSS
// profile's data.go, and this file follows its order of steps. What still
// differs is what the public API cannot do, by design:
//   - Nothing is backdated. The OSS profile dates its instances and its
//     deployment journal to the dataset's July and August 2026 history; here
//     everything is created when the seed runs, in the same order, so the
//     same instances come first.
//   - The audit trail is the real one. The OSS profile's seeder never runs
//     the CDC consumer, so it writes a short, hand-written audit story into
//     the table itself, including flag evaluations attached to instances: a
//     shape live entries do not have, since kaiten records an evaluation for
//     the organization, without an instance. This seed evaluates no flag, so
//     its trail has no evaluation entry: it is what kaiten records for this
//     seed's calls, attributed to Ops Team.
//   - The OSS organization's five local dev identities are not seeded: the
//     members of a hosted organization are its real users.
//   - InstanceInput has no status field at create time; Instances.UpdateStatus
//     is used as a follow-up call instead, and there is no equivalent for
//     lifecycle_stage (not set for any sushi-shop instance, same as OSS).
//   - ServiceAccounts have no delete endpoint (MetadataFields.Archive exists
//     and is used by Reset) -- Reset leaves the seeded "Ops Team" and "SDK"
//     service accounts and their tokens behind, and the next Seed takes both
//     accounts over again, minting each a fresh token in place of the one
//     left active.
//   - The billing catalogue -- the licenses' pricing types and prices, their
//     families' catalogue settings, monthly-orders' sale unit, the add-ons and
//     the vouchers -- is written only when the target kaiten has billing on
//     for the organization (billingOn), and Ops Team's token names the add-on
//     and voucher modules only then. Otherwise the rest is seeded exactly as
//     before the catalogue existed. The OSS profile always writes it.
//   - The License matrix's notes are written through a console operation no
//     SDK maps, so only a port that reaches Core in process writes them
//     (Core.UpdateLicenseEntitlementNotes); the SDK-backed port seeds the rest
//     without them.
//   - The combined entitlement (monthly-activity) and the per-resource one
//     (tables-per-location) are fields and a route the pinned SDK does not
//     carry, so only a port that reaches Core in process creates them and
//     reports per resource (Core.CreateShapedEntitlement,
//     Core.ReportResourceUsage). The SDK-backed port creates neither, rather
//     than a plain NUMBER in their place, and seeds the rest, monthly
//     reservations included, without them: no grant of the per-resource one,
//     and none of its usage.
package seed

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"slices"
	"time"

	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
	sdk "github.com/kaitencloud/sdk-go"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/platform/principal"
)

// Entities are the slugs (and the one service account slug) of everything a
// Seed call created, precise enough for Reset to delete exactly this and
// nothing else. A Seed that failed leaves the part it got to (see Record).
// Must stay structurally identical to rundb.Entities -- see that type's doc
// comment.
type Entities struct {
	EntitlementGroupSlugs []string
	EntitlementSlugs      []string
	LicenseSlugs          []string
	DeploymentZoneSlugs   []string
	ComponentSlugs        []string
	ReleaseSlugs          []string
	MetadataFieldIDs      []string
	CustomerSlugs         []string
	InstanceSlugs         []string
	FeatureFlagSlugs      []string
	ServiceAccountSlug    string

	// The billing catalogue's, empty when Seed found billing off (billingOn):
	// the families given a fallback, the add-ons, and the vouchers by id.
	FallbackFamilySlugs []string
	AddonSlugs          []string
	VoucherIDs          []string
}

// Seed creates the full Kaiten Sushi Shop demo dataset for the calling org.
// Only meaningful to call when the org has no existing demo data (see
// Reset) -- every slug below is fixed, so a second Seed without an
// intervening Reset fails with a conflict on the first entitlement group
// create. What a Reset could not remove is taken over instead: the two
// service accounts, and the entitlements, flag and vouchers a redeemed voucher
// keeps. So is a metadata field key an active field already declares.
func Seed(ctx context.Context, client Core) (Entities, error) {
	return Reseed(ctx, client, Entities{}, func(context.Context, Entities) error { return nil })
}

// Reseed is Seed over leftover, what a run that did not finish recorded: it is
// removed first, as Reset does, and the dataset is then created whole. record
// is given what is there as it changes.
//
// Nothing resumes where the failed run stopped, because the writes do not
// allow it. A usage report adds to its counter, so replaying them counts
// twice; a license version is numbered by the ones before it; and a slug alone
// does not say how far the grants, prices or status after it went.
//
// The removal is Ops Team's, unlike a Reset's: the leftover is what Ops Team
// created, and the caller's own credential, a session that may last a minute,
// is needed for nothing after Ops Team's token is minted.
func Reseed(ctx context.Context, client Core, leftover Entities, record Record) (Entities, error) {
	// Asked as the caller, before Ops Team's token is minted: the answer
	// decides the scopes it carries.
	billing := billingOn(ctx, client)

	ctx, err := asOpsTeam(ctx, client, billing || leftover.holdBilling())
	if err != nil {
		return Entities{}, err
	}

	if err := Reset(ctx, client, leftover); err != nil {
		return Entities{}, fmt.Errorf("remove what an unfinished run left: %w", err)
	}
	if err := record(ctx, Entities{}); err != nil {
		return Entities{}, err
	}
	return seedDataset(ctx, recording(client, record), billing)
}

// MissingScope is the first permission seeding over leftover needs and the
// caller does not hold, "" when it holds them all. Kaiten lets nobody mint a
// token that can do more than they can, so the caller needs all that Ops Team's
// token carries.
func MissingScope(ctx context.Context, client Core, leftover Entities, holds func(string) bool) string {
	if required := firstMissing(opsTeamAccount.Token.Scopes, holds); required != "" {
		return required
	}
	required := firstMissing(opsTeamBillingScopes, holds)
	if required != "" && (leftover.holdBilling() || billingOn(ctx, client)) {
		return required
	}
	return ""
}

// MissingResetScope is the first permission a Reset of entities needs and the
// caller, who makes it, does not hold. It mints no token, so it asks for less
// than a Seed.
func MissingResetScope(entities Entities, holds func(string) bool) string {
	required := slices.DeleteFunc(slices.Clone(opsTeamAccount.Token.Scopes), func(s string) bool {
		return s == scope.Write(scope.Tokens) || s == scope.Write(scope.Organizations)
	})
	if entities.holdBilling() {
		required = append(required, opsTeamBillingScopes...)
	}
	return firstMissing(required, holds)
}

func firstMissing(scopes []string, holds func(string) bool) string {
	for _, required := range scopes {
		if !holds(required) {
			return required
		}
	}
	return ""
}

// holdBilling reports whether removing the entities writes the modules only
// billing brings.
func (e Entities) holdBilling() bool { return len(e.AddonSlugs) > 0 || len(e.VoucherIDs) > 0 }

// seedDataset creates the dataset, as the principal in ctx.
func seedDataset(ctx context.Context, client Core, billing bool) (Entities, error) {
	entities := Entities{
		EntitlementGroupSlugs: groupSlugs(),
		EntitlementSlugs:      entitlementSlugs(),
		LicenseSlugs:          licenseSlugs(),
		DeploymentZoneSlugs:   deploymentZoneSlugs(),
		ComponentSlugs:        componentSlugs(),
		ReleaseSlugs:          releaseSlugs(),
		CustomerSlugs:         customerSlugs(),
		InstanceSlugs:         instanceSlugs(),
		FeatureFlagSlugs:      featureFlagSlugs(),
		ServiceAccountSlug:    sdkAccount.Slug,
	}

	if err := seedEntitlementGroups(ctx, client); err != nil {
		return Entities{}, err
	}

	// missing are the entitlements this port could not create: nothing
	// below grants them or reports on them.
	missing, err := seedEntitlements(ctx, client, billing)
	if err != nil {
		return Entities{}, err
	}
	entities.EntitlementSlugs = slices.DeleteFunc(entities.EntitlementSlugs, func(slug string) bool { return missing[slug] })

	catalogue, err := seedLicenses(ctx, client, billing)
	if err != nil {
		return Entities{}, err
	}
	if err := seedLicenseEntitlements(ctx, client, missing); err != nil {
		return Entities{}, err
	}
	// The License matrix's notes, once the grants exist: a grant decides its
	// cell, so a cell marked to decide must be one no grant will fill. Nothing
	// later publishes the draft that holds it.
	if err := seedLicenseNotes(ctx, client); err != nil {
		return Entities{}, err
	}

	// The prices come after the grants an OVERAGE price meters, and before
	// Premium v1 is withdrawn below: an archived version takes no new price.
	if billing {
		if err := seedLicensePricing(ctx, client); err != nil {
			return Entities{}, err
		}
		if err := seedAddons(ctx, client); err != nil {
			return Entities{}, err
		}
		entities.FallbackFamilySlugs, entities.AddonSlugs = fallbackFamilySlugs(), addonSlugs()
	}

	releaseIDByVersion, err := seedReleases(ctx, client)
	if err != nil {
		return Entities{}, err
	}

	metadataFieldIDs, err := seedMetadataFields(ctx, client)
	if err != nil {
		return Entities{}, err
	}
	entities.MetadataFieldIDs = metadataFieldIDs

	zoneIDBySlug, err := seedDeploymentZones(ctx, client, releaseIDByVersion)
	if err != nil {
		return Entities{}, err
	}

	if err := seedCustomersAndInstances(ctx, client, catalogue, zoneIDBySlug); err != nil {
		return Entities{}, err
	}

	// Withdraw the versions instances were pinned to while those versions
	// were still on sale. An instance keeps a version that is archived; it
	// just cannot be given one.
	if err := archiveLicenses(ctx, client, catalogue.withdrawnLater); err != nil {
		return Entities{}, err
	}

	if err := seedUsage(ctx, client, missing); err != nil {
		return Entities{}, err
	}

	if err := seedFeatureFlags(ctx, client); err != nil {
		return Entities{}, err
	}

	// After the flags: TRACKING-PILOT grants one.
	if billing {
		if entities.VoucherIDs, err = seedVouchers(ctx, client, catalogue); err != nil {
			return Entities{}, err
		}
	}

	if err := seedServiceAccount(ctx, client); err != nil {
		return Entities{}, err
	}

	return entities, nil
}

// Reset deletes everything a prior Seed call created, or what one that failed
// got to, in dependency order: instances first (kaiten cascades their usage, add-on attachments and
// voucher redemptions), then the billing catalogue, then license↔entitlement
// associations, then licenses and entitlements, then entitlement groups,
// then deployment zones, releases and components (newest-version first,
// mirroring their previous_*_id chains), then customers, then feature flags.
// Safe to call again if it fails partway: a step whose target is already gone
// (404) goes past it.
//
// The billing catalogue goes before what it holds: vouchers hold the
// entitlements and the flag their grants name, add-ons the entitlements they
// grant, a price the grant it meters, and a fallback the family it names.
// Vouchers are deleted, which frees their codes. One redeemed at least once
// is history and cannot be, and a kaiten before 26.10.8 deletes none (no
// DELETE /vouchers/{id}): those are archived. An archived voucher keeps its
// code and its grants, so the entitlements and the flag those name cannot be
// deleted either. Reset keeps them, and the next Seed takes them over, the
// voucher as it is.
//
// Two more things Reset cannot undo, both because the API doesn't expose a
// way to: the seeded "SDK" service account (and its token) has no delete
// endpoint, and metadata field definitions can only be archived, not
// removed outright (archiving is enough to let a fresh Seed reuse the same
// keys, which is all Reset needs).
func Reset(ctx context.Context, client Core, entities Entities) error {
	for _, slug := range entities.InstanceSlugs {
		if err := gone(client.DeleteInstance(ctx, slug)); err != nil {
			return fmt.Errorf("delete instance %q: %w", slug, err)
		}
	}

	if err := resetVouchers(ctx, client, entities.VoucherIDs); err != nil {
		return err
	}
	if err := resetAddons(ctx, client, entities.AddonSlugs); err != nil {
		return err
	}
	for _, slug := range entities.FallbackFamilySlugs {
		err := client.UpdateLicenseFamily(ctx, slug, sdk.LicenseFamilyUpdate{FallbackLicenseFamilySlug: new("")})
		if err := gone(err); err != nil {
			return fmt.Errorf("clear the fallback of license family %q: %w", slug, err)
		}
	}

	for _, licSlug := range entities.LicenseSlugs {
		for _, entSlug := range entities.EntitlementSlugs {
			if err := unassignEntitlement(ctx, client, licSlug, entSlug); err != nil {
				return fmt.Errorf("unassign entitlement %q from license %q: %w", entSlug, licSlug, err)
			}
		}
	}
	// Newest version first: the slugs are listed oldest first within each
	// family, and deleting a family's last version deletes the family.
	for i := len(entities.LicenseSlugs) - 1; i >= 0; i-- {
		slug := entities.LicenseSlugs[i]
		if err := gone(client.DeleteLicense(ctx, slug)); err != nil {
			return fmt.Errorf("delete license %q: %w", slug, err)
		}
	}
	// Newest first: a combined entitlement is created after its sources, and
	// an entitlement a combined one still sums cannot be deleted.
	for _, slug := range slices.Backward(entities.EntitlementSlugs) {
		err := gone(client.DeleteEntitlement(ctx, slug))
		if isConflict(err, "DeleteEntitlement.InUseConflict") {
			slog.InfoContext(ctx, "demo reset: entitlement still held, kept for the next seed", "entitlement", slug)
			continue
		}
		if err != nil {
			return fmt.Errorf("delete entitlement %q: %w", slug, err)
		}
	}
	for _, slug := range entities.EntitlementGroupSlugs {
		if err := gone(client.DeleteEntitlementGroup(ctx, slug)); err != nil {
			return fmt.Errorf("delete entitlement group %q: %w", slug, err)
		}
	}

	for _, slug := range entities.DeploymentZoneSlugs {
		if err := gone(client.DeleteDeploymentZone(ctx, slug)); err != nil {
			return fmt.Errorf("delete deployment zone %q: %w", slug, err)
		}
	}
	for i := len(entities.ReleaseSlugs) - 1; i >= 0; i-- {
		slug := entities.ReleaseSlugs[i]
		if err := gone(client.DeleteRelease(ctx, slug)); err != nil {
			return fmt.Errorf("delete release %q: %w", slug, err)
		}
	}
	for i := len(entities.ComponentSlugs) - 1; i >= 0; i-- {
		slug := entities.ComponentSlugs[i]
		if err := gone(client.DeleteComponent(ctx, slug)); err != nil {
			return fmt.Errorf("delete component %q: %w", slug, err)
		}
	}

	// An archived field answers 404 too.
	for _, id := range entities.MetadataFieldIDs {
		if err := client.ArchiveMetadataField(ctx, id); gone(err) != nil {
			return fmt.Errorf("archive metadata field %q: %w", id, err)
		}
	}

	for _, slug := range entities.CustomerSlugs {
		if err := gone(client.DeleteCustomer(ctx, slug)); err != nil {
			return fmt.Errorf("delete customer %q: %w", slug, err)
		}
	}

	for _, slug := range entities.FeatureFlagSlugs {
		err := gone(client.DeleteFeatureFlag(ctx, slug))
		if isConflict(err, "DeleteFeatureFlag.InUseConflict") {
			slog.InfoContext(ctx, "demo reset: feature flag still held, kept for the next seed", "feature_flag", slug)
			continue
		}
		if err != nil {
			return fmt.Errorf("delete feature flag %q: %w", slug, err)
		}
	}

	return nil
}

// resetVouchers deletes the vouchers, or archives those that cannot be: a
// voucher redeemed at least once (409), and every voucher on a kaiten without
// the delete (405). Archiving one already archived is a retry's no-op.
func resetVouchers(ctx context.Context, client Core, ids []string) error {
	for _, id := range ids {
		err := gone(client.DeleteVoucher(ctx, id))
		if apiStatus(err) == http.StatusMethodNotAllowed || isConflict(err, "DeleteVoucher.Redeemed") {
			err = client.ArchiveVoucher(ctx, id)
			if isConflict(err, "ArchiveVoucher.AlreadyArchived") {
				err = nil
			}
		}
		if err != nil {
			return fmt.Errorf("delete voucher %q: %w", id, err)
		}
	}
	return nil
}

// resetAddons deletes the add-ons, each once its grants are gone: an add-on
// that grants something cannot be deleted. Its prices and the license
// families it fits go with it, its family with its last version, and the
// instances it was attached to are already gone, their attachments with them.
func resetAddons(ctx context.Context, client Core, slugs []string) error {
	for _, slug := range slugs {
		grants, err := client.ListAddonEntitlements(ctx, slug)
		if apiStatus(err) == http.StatusNotFound {
			continue
		}
		if err != nil {
			return fmt.Errorf("list the grants of add-on %q: %w", slug, err)
		}
		for _, grant := range grants {
			if err := gone(client.UnassignAddonEntitlement(ctx, slug, grant.EntitlementSlug)); err != nil {
				return fmt.Errorf("unassign entitlement %q from add-on %q: %w", grant.EntitlementSlug, slug, err)
			}
		}
		if err := gone(client.DeleteAddon(ctx, slug)); err != nil {
			return fmt.Errorf("delete add-on %q: %w", slug, err)
		}
	}
	return nil
}

// unassignEntitlement removes licSlug's grant of entSlug. A grant an active
// price meters stays while the price is active, so those prices are
// deprecated first -- a price is never deleted; the license takes it along.
func unassignEntitlement(ctx context.Context, client Core, licSlug, entSlug string) error {
	err := gone(client.UnassignLicenseEntitlement(ctx, licSlug, entSlug))
	if !isConflict(err, "DeleteLicenseEntitlement.MeteredByPrice") {
		return err
	}
	prices, err := client.ListLicensePrices(ctx, licSlug)
	if err != nil {
		return err
	}
	for _, price := range prices {
		if price.Status == sdk.PriceStatusACTIVE && price.Metered != nil && price.Metered.EntitlementSlug == entSlug {
			if err := client.DeprecateLicensePrice(ctx, licSlug, deref(price.Id)); err != nil {
				return err
			}
		}
	}
	return gone(client.UnassignLicenseEntitlement(ctx, licSlug, entSlug))
}

// ── Static slug lists (Entities bookkeeping) ────────────────────────────────
// Every resource below is created with an explicit slug matching the source
// dataset, so Entities can be built from the data literals directly instead
// of threading return values through every step just to remember them.

func groupSlugs() []string {
	slugs := make([]string, len(entitlementGroupDefs))
	for i, g := range entitlementGroupDefs {
		slugs[i] = g.Slug
	}
	return slugs
}

func entitlementSlugs() []string {
	slugs := make([]string, len(entitlementDefs))
	for i, e := range entitlementDefs {
		slugs[i] = e.Slug
	}
	return slugs
}

// licenseSlugs lists every version of every family, oldest first within each.
func licenseSlugs() []string {
	var slugs []string
	for _, l := range licenseDefs {
		for vi := range l.Versions {
			slugs = append(slugs, l.versionSlug(vi))
		}
	}
	return slugs
}

func deploymentZoneSlugs() []string {
	slugs := make([]string, len(deploymentZoneDefs))
	for i, z := range deploymentZoneDefs {
		slugs[i] = z.Slug
	}
	return slugs
}

// componentSlugs lists the components in creation order, each version after
// the one it follows.
func componentSlugs() []string {
	var slugs []string
	for _, r := range releaseDefs {
		for _, patch := range r.Patches {
			if !patch.Remove {
				slugs = append(slugs, patch.Slug)
			}
		}
	}
	return slugs
}

func releaseSlugs() []string {
	slugs := make([]string, len(releaseDefs))
	for i, r := range releaseDefs {
		slugs[i] = r.Slug
	}
	return slugs
}

func customerSlugs() []string {
	slugs := make([]string, len(customerDefs))
	for i, c := range customerDefs {
		slugs[i] = c.Slug
	}
	return slugs
}

func instanceSlugs() []string {
	var slugs []string
	for _, c := range customerDefs {
		for _, inst := range c.Instances {
			slugs = append(slugs, inst.Slug)
		}
	}
	return slugs
}

func featureFlagSlugs() []string {
	slugs := make([]string, len(featureFlagDefs))
	for i, f := range featureFlagDefs {
		slugs[i] = f.Slug
	}
	return slugs
}

func fallbackFamilySlugs() []string {
	var slugs []string
	for _, l := range licenseDefs {
		if l.Fallback != nil {
			slugs = append(slugs, l.Slug)
		}
	}
	return slugs
}

func addonSlugs() []string {
	slugs := make([]string, len(addonDefs))
	for i, a := range addonDefs {
		slugs[i] = deref(a.Addon.Slug)
	}
	return slugs
}

// ── Entitlement groups & entitlements ───────────────────────────────────────

func seedEntitlementGroups(ctx context.Context, client Core) error {
	for _, g := range entitlementGroupDefs {
		if err := client.CreateEntitlementGroup(ctx, sdk.EntitlementGroupInput{
			Name: g.Name,
			Slug: &g.Slug,
		}); err != nil {
			return fmt.Errorf("create entitlement group %q: %w", g.Slug, err)
		}
	}
	return nil
}

// seedEntitlements creates the catalogue's entitlements, in order, so that a
// combined one comes after its sources, with their sale unit when billing is
// on. One a Reset kept, a redeemed voucher's grant holding it, is taken over as
// defined here, its groups included. It answers the slugs of the ones this port
// could not create: a combined or per-resource entitlement, through a port
// without CreateShapedEntitlement. Those are logged and left out, never created
// as a plain NUMBER instead.
func seedEntitlements(ctx context.Context, client Core, billing bool) (map[string]bool, error) {
	missing := map[string]bool{}
	for _, e := range entitlementDefs {
		desc := e.Description
		icon := e.Icon
		userFacing := true
		displayOrder := e.DisplayOrder
		input := sdk.EntitlementInput{
			Name:              e.Name,
			Slug:              &e.Slug,
			Description:       &desc,
			Type:              &e.Type,
			AggregationMethod: e.AggregationMethod,
			ResetPeriod:       e.ResetPeriod,
			ResetAnchor:       e.ResetAnchor,
			GroupSlugs:        e.GroupSlugs,
			Icon:              &icon,
			UnitSingular:      e.UnitSingular,
			UnitPlural:        e.UnitPlural,
			UserFacing:        &userFacing,
			DisplayOrder:      &displayOrder,
		}
		if billing {
			input.SaleUnitSingular, input.SaleUnitPlural, input.SaleUnitFactor = e.SaleUnitSingular, e.SaleUnitPlural, e.SaleUnitFactor
		}
		if !e.Shape.Plain() {
			if client.CreateShapedEntitlement == nil || client.UpdateShapedEntitlement == nil {
				slog.InfoContext(ctx, "demo seed: entitlement left out, this port cannot create it", "entitlement", e.Slug)
				missing[e.Slug] = true
				continue
			}
			err := client.CreateShapedEntitlement(ctx, input, e.Shape)
			if isConflict(err, "CreateEntitlement.SlugConflict") {
				err = client.UpdateShapedEntitlement(ctx, e.Slug, input, e.Shape)
			}
			if err != nil {
				return nil, fmt.Errorf("create entitlement %q: %w", e.Slug, err)
			}
			continue
		}
		err := client.CreateEntitlement(ctx, input)
		if isConflict(err, "CreateEntitlement.SlugConflict") {
			err = client.UpdateEntitlement(ctx, e.Slug, input)
		}
		if err != nil {
			return nil, fmt.Errorf("create entitlement %q: %w", e.Slug, err)
		}
	}
	return missing, nil
}

// ── Licenses ────────────────────────────────────────────────────────────────

// seededCatalogue is what seedLicenses leaves for the steps after it, keyed by
// license name.
type seededCatalogue struct {
	// current is the id of the version each family resolves to: what an
	// instance is pinned to unless it names a version.
	current map[string]string
	// versions is the id of every version, oldest first.
	versions map[string][]string
	// withdrawnLater are the slugs of the archived versions an instance is
	// pinned to. No instance can be given an archived version, so these stay
	// on sale until the instances exist, and are archived right after.
	withdrawnLater []string
}

// instanceLicenseID is the version inst is pinned to: the one it names, or the
// one its family resolves to.
func (c seededCatalogue) instanceLicenseID(inst instanceDef) (string, error) {
	if inst.LicenseVersion == 0 {
		id, ok := c.current[inst.LicenseName]
		if !ok {
			return "", fmt.Errorf("license %q not found", inst.LicenseName)
		}
		return id, nil
	}

	versions := c.versions[inst.LicenseName]
	if inst.LicenseVersion < 0 || inst.LicenseVersion > len(versions) {
		return "", fmt.Errorf("license %q has no version %d", inst.LicenseName, inst.LicenseVersion)
	}
	return versions[inst.LicenseVersion-1], nil
}

// pinnedToVersion reports whether an instance names version vi (0-based) of the
// license called name.
func pinnedToVersion(name string, vi int) bool {
	for _, c := range customerDefs {
		for _, inst := range c.Instances {
			if inst.LicenseName == name && inst.LicenseVersion == vi+1 {
				return true
			}
		}
	}
	return false
}

// creationState is the state a version is created in: an archived one starts
// published, since only a version that was on sale can be withdrawn.
func creationState(state sdk.LicenseLifecycleState) sdk.LicenseLifecycleState {
	if state == sdk.LicenseLifecycleArchived {
		return sdk.LicenseLifecyclePublished
	}
	return state
}

// seedLicenses creates every version of each family, with the family's pricing
// type and call to action when billing is on: they are set when a version is
// created.
func seedLicenses(ctx context.Context, client Core, billing bool) (seededCatalogue, error) {
	catalogue := seededCatalogue{
		current:  make(map[string]string, len(licenseDefs)),
		versions: make(map[string][]string, len(licenseDefs)),
	}

	for _, l := range licenseDefs {
		var toArchive []string
		var heldBack []string

		for vi, version := range l.Versions {
			versionName := fmt.Sprintf("%s v%d", l.Name, vi+1)
			state := creationState(version.LifecycleState)
			input := sdk.LicenseInput{
				Name:           l.Name,
				Description:    version.Description,
				Type:           l.Type,
				VersionName:    &versionName,
				IsDefault:      version.IsDefault,
				LifecycleState: &state,
			}
			if billing {
				input.PricingType, input.SelfServeCtaURL = &l.PricingType, l.SelfServeCtaURL
			}
			// The first version opens the family under its slug. A later one
			// names the family, and the API gives it {slug}-v{n}.
			if vi == 0 {
				input.Slug = &l.Slug
			} else {
				input.FamilySlug = &l.Slug
			}

			created, err := client.CreateLicense(ctx, input)
			if err != nil {
				return seededCatalogue{}, fmt.Errorf("create license %q v%d: %w", l.Name, vi+1, err)
			}
			slug := l.versionSlug(vi)
			if got := deref(created.Slug); got != slug {
				return seededCatalogue{}, fmt.Errorf("create license %q v%d: got slug %q, want %q", l.Name, vi+1, got, slug)
			}
			catalogue.versions[l.Name] = append(catalogue.versions[l.Name], deref(created.Id))

			switch {
			case version.LifecycleState != sdk.LicenseLifecycleArchived:
			case pinnedToVersion(l.Name, vi):
				heldBack = append(heldBack, slug)
				catalogue.withdrawnLater = append(catalogue.withdrawnLater, slug)
			default:
				toArchive = append(toArchive, slug)
			}
		}

		// Withdrawn now that the later versions exist, the way a vendor retires
		// one -- except those an instance is still to be pinned to.
		if err := archiveLicenses(ctx, client, toArchive); err != nil {
			return seededCatalogue{}, err
		}

		// What instances get pinned to: whatever the family resolves to now,
		// asked of the family endpoint, so the seed cannot drift from the rule
		// the dataset exists to show -- and deliberately not the last version
		// created, which can be a draft.
		family, err := client.GetLicenseFamily(ctx, l.Slug)
		if err != nil {
			return seededCatalogue{}, fmt.Errorf("resolve license family %q: %w", l.Slug, err)
		}
		if family.CurrentVersion == nil {
			return seededCatalogue{}, fmt.Errorf("license family %q has no published version for instances to use", l.Slug)
		}
		// A version held back is still on sale at this point, so it counts in
		// the resolution above. It must not be what the family resolves to, or
		// archiving it later would move the family's other instances' version
		// from under them.
		if current := deref(family.CurrentVersion.Slug); slices.Contains(heldBack, current) {
			return seededCatalogue{}, fmt.Errorf("license family %q resolves to %q, which is archived once its instances exist", l.Slug, current)
		}
		catalogue.current[l.Name] = deref(family.CurrentVersion.Id)
	}

	return catalogue, nil
}

func archiveLicenses(ctx context.Context, client Core, slugs []string) error {
	for _, slug := range slugs {
		if err := client.ArchiveLicense(ctx, slug); err != nil {
			return fmt.Errorf("archive license %q: %w", slug, err)
		}
	}
	return nil
}

// seedLicenseEntitlements grants every version of each family what that
// version grants (versionGrants), with each numeric grant's allowance, but for
// the entitlements this port could not create (missing).
func seedLicenseEntitlements(ctx context.Context, client Core, missing map[string]bool) error {
	for _, l := range licenseDefs {
		for vi := range l.Versions {
			slug := l.versionSlug(vi)
			grants := versionGrants(l, vi)
			for _, e := range entitlementDefs {
				grant, ok := grants[e.Slug]
				if !ok || missing[e.Slug] {
					continue
				}
				if err := client.AssociateLicenseEntitlement(ctx, slug, e.Slug, grant.Value, grant.OveragePercent); err != nil {
					return fmt.Errorf("associate %q with license %q: %w", e.Slug, slug, err)
				}
			}
		}
	}
	return nil
}

// seedLicenseNotes writes each version's notes on the License matrix, as Ops
// Team. The write replaces the cells it names and publishes no event; Reset
// needs no step for it, a note going with its version. A port that cannot
// write notes -- the SDK-backed one, no SDK mapping the operation -- seeds the
// rest without them, the cell to decide then showing as an empty cell.
func seedLicenseNotes(ctx context.Context, client Core) error {
	if client.UpdateLicenseEntitlementNotes == nil {
		slog.InfoContext(ctx, "demo seed: no License matrix notes, this port cannot write them")
		return nil
	}
	for _, l := range licenseDefs {
		for vi, version := range l.Versions {
			if len(version.Notes) == 0 {
				continue
			}
			if err := client.UpdateLicenseEntitlementNotes(ctx, l.versionSlug(vi), version.Notes); err != nil {
				return fmt.Errorf("notes of license %q: %w", l.versionSlug(vi), err)
			}
		}
	}
	return nil
}

// ── Billing catalogue ────────────────────────────────────────────────────────

// billingOn asks the target kaiten whether the caller's organization can use
// billing there, which decides whether the seed writes the billing catalogue.
// Anything short of a yes skips the catalogue and nothing else: a kaiten
// older than billing has no such route (404), one with billing off says why,
// and one that cannot answer is taken as off rather than failing a seed that
// does not need billing.
func billingOn(ctx context.Context, client Core) bool {
	capabilities, err := client.BillingCapabilities(ctx)
	switch {
	case apiStatus(err) == http.StatusNotFound:
		slog.InfoContext(ctx, "demo seed: no billing catalogue, this kaiten predates billing")
	case err != nil:
		slog.WarnContext(ctx, "demo seed: no billing catalogue, billing capabilities unavailable", "error", err)
	case !capabilities.Enabled:
		slog.InfoContext(ctx, "demo seed: no billing catalogue, billing is off", "reason", deref(capabilities.DisabledReason))
	default:
		return true
	}
	return false
}

// seedLicensePricing prices every version of each license and settles its
// family's catalogue settings: listed publicly, and the family it falls back
// to. The pricing type was set when each version was created.
func seedLicensePricing(ctx context.Context, client Core) error {
	for _, l := range licenseDefs {
		for vi, version := range l.Versions {
			for _, price := range version.Prices {
				if err := client.CreateLicensePrice(ctx, l.versionSlug(vi), price); err != nil {
					return fmt.Errorf("price %q of license %q: %w", deref(price.DisplayLabel), l.versionSlug(vi), err)
				}
			}
		}
		if err := client.UpdateLicenseFamily(ctx, l.Slug, sdk.LicenseFamilyUpdate{
			IsPublic:                  &l.Public,
			FallbackLicenseFamilySlug: l.Fallback,
		}); err != nil {
			return fmt.Errorf("license family %q settings: %w", l.Slug, err)
		}
	}
	return nil
}

// seedAddons creates each add-on with its prices, its grants and the license
// families it fits, then lists the public ones. Each opens its family under
// its own slug, which is how the family is addressed.
func seedAddons(ctx context.Context, client Core) error {
	for _, a := range addonDefs {
		slug := deref(a.Addon.Slug)
		if err := client.CreateAddon(ctx, a.Addon); err != nil {
			return fmt.Errorf("create add-on %q: %w", slug, err)
		}
		for _, price := range a.Prices {
			if err := client.CreateAddonPrice(ctx, slug, addonPrice(price)); err != nil {
				return fmt.Errorf("price %q of add-on %q: %w", deref(price.DisplayLabel), slug, err)
			}
		}
		for _, grant := range a.Grants {
			if err := client.AssignAddonEntitlement(ctx, slug, grant); err != nil {
				return fmt.Errorf("add-on %q grants %q: %w", slug, grant.EntitlementSlug, err)
			}
		}
		for _, family := range a.Compatible {
			if err := client.SetAddonCompatibility(ctx, slug, family); err != nil {
				return fmt.Errorf("add-on %q fits %q: %w", slug, family, err)
			}
		}
		if a.Public {
			if err := client.UpdateAddonFamily(ctx, slug, sdk.AddonFamilyVisibility{IsPublic: new(true)}); err != nil {
				return fmt.Errorf("add-on family %q: %w", slug, err)
			}
		}
	}
	return nil
}

// seedVouchers creates each voucher and publishes it, and returns their ids.
// A code already taken is a voucher a Reset could only archive (see Reset):
// it is taken over as it is, archived, so the seed goes on and the next Reset
// tries it again.
func seedVouchers(ctx context.Context, client Core, catalogue seededCatalogue) ([]string, error) {
	licenseIDs := make(map[string]string)
	for _, l := range licenseDefs {
		for vi, id := range catalogue.versions[l.Name] {
			licenseIDs[l.versionSlug(vi)] = id
		}
	}

	now := time.Now().UTC()
	ids := make([]string, 0, len(voucherDefs))
	for _, v := range voucherDefs {
		draft := v.Draft
		code := deref(draft.Code)
		applicable := make([]string, 0, len(v.ApplicableLicenses))
		for _, slug := range v.ApplicableLicenses {
			id, ok := licenseIDs[slug]
			if !ok {
				return nil, fmt.Errorf("voucher %q applies to unknown license %q", code, slug)
			}
			applicable = append(applicable, id)
		}
		draft.ApplicableLicenseIds = &applicable
		if draft.ExpiresAt != nil {
			draft.ExpiresAt = new(relativeToNow(*draft.ExpiresAt, now))
		}

		voucher, err := client.CreateVoucher(ctx, draft)
		switch {
		case isConflict(err, "CreateVoucher.CodeConflict"):
			slog.InfoContext(ctx, "demo seed: voucher code already taken, its voucher kept as it is", "code", code)
			voucher, err = client.LookupVoucher(ctx, sdk.VoucherCode{Code: code})
		case err == nil:
			err = client.PublishVoucher(ctx, deref(voucher.Id))
		}
		if err != nil {
			return nil, fmt.Errorf("voucher %q: %w", code, err)
		}
		ids = append(ids, deref(voucher.Id))
	}
	return ids, nil
}

// ── Components & releases ────────────────────────────────────────────────────

// seedReleases creates each release after the components its patches add, the
// next version of a component as the successor of the one it follows.
func seedReleases(ctx context.Context, client Core) (map[string]string, error) {
	// What each release ships is settled before anything is created, so a
	// patch that removes a component the release does not have fails the seed
	// here rather than halfway through the catalogue.
	bundles, err := releaseBundles()
	if err != nil {
		return nil, err
	}

	idByVersion := make(map[string]string, len(releaseDefs))
	componentIDBySlug := make(map[string]string)

	for _, r := range releaseDefs {
		for _, patch := range r.Patches {
			if patch.Remove {
				continue
			}

			var previousID *string
			if patch.PreviousSlug != "" {
				id, ok := componentIDBySlug[patch.PreviousSlug]
				if !ok {
					return nil, fmt.Errorf("component %q follows unknown component %q", patch.Slug, patch.PreviousSlug)
				}
				previousID = &id
			}

			created, err := client.CreateComponent(ctx, sdk.ComponentInput{
				Name:                patch.Name,
				Version:             patch.Version,
				Slug:                &patch.Slug,
				Description:         &patch.Description,
				PreviousComponentID: previousID,
			})
			if err != nil {
				return nil, fmt.Errorf("create component %q: %w", patch.Slug, err)
			}
			componentIDBySlug[patch.Slug] = deref(created.Id)
		}

		componentIDs := make([]string, 0, len(bundles[r.Version]))
		for _, slug := range bundles[r.Version] {
			id, ok := componentIDBySlug[slug]
			if !ok {
				return nil, fmt.Errorf("release %q bundles component %q, which no patch created", r.Version, slug)
			}
			componentIDs = append(componentIDs, id)
		}

		desc := r.Description
		created, err := client.CreateRelease(ctx, sdk.ReleaseInput{
			Version:      r.Version,
			Slug:         &r.Slug,
			Description:  &desc,
			ComponentIDs: componentIDs,
		})
		if err != nil {
			return nil, fmt.Errorf("create release %q: %w", r.Version, err)
		}
		idByVersion[r.Version] = deref(created.Id)
	}

	return idByVersion, nil
}

// ── Metadata fields ──────────────────────────────────────────────────────────

// seedMetadataFields declares the fields and returns their ids. A key already
// declared by an active field -- the beta lists are ones an organization may
// have declared itself -- is taken over as defined here rather than failing the
// seed, and Reset archives it with the rest.
func seedMetadataFields(ctx context.Context, client Core) ([]string, error) {
	ids := make([]string, 0, len(metadataFieldDefs))
	for _, f := range metadataFieldDefs {
		created, err := client.CreateMetadataField(ctx, sdk.MetadataFieldInput{
			ResourceType: f.ResourceType,
			Key:          f.Key,
			Label:        f.Label,
			JSONSchema:   f.JSONSchema,
			DisplayOrder: f.DisplayOrder,
		})
		if isConflict(err, "CreateMetadataField.KeyConflict") {
			created, err = takeOverMetadataField(ctx, client, f)
		}
		if err != nil {
			return nil, fmt.Errorf("create metadata field %q: %w", f.Key, err)
		}
		ids = append(ids, deref(created.Id))
	}
	return ids, nil
}

// takeOverMetadataField gives the active field declaring f's key f's label and
// schema. Only the label and the schema can change on a field; kaiten refuses a
// schema of another type, which then fails the seed.
func takeOverMetadataField(ctx context.Context, client Core, f metadataFieldDef) (sdk.MetadataField, error) {
	fields, err := client.ListMetadataFields(ctx, f.ResourceType)
	if err != nil {
		return sdk.MetadataField{}, err
	}
	for _, field := range fields {
		if field.Key != f.Key || field.ArchivedAt != nil {
			continue
		}
		slog.InfoContext(ctx, "demo seed: metadata field already declared, taken over", "key", f.Key)
		return client.UpdateMetadataField(ctx, deref(field.Id), sdk.MetadataFieldUpdateInput{
			Label:      f.Label,
			JSONSchema: f.JSONSchema,
		})
	}
	return sdk.MetadataField{}, fmt.Errorf("key %q conflicts, but no active field declares it", f.Key)
}

// ── Deployment zones ─────────────────────────────────────────────────────────

func seedDeploymentZones(ctx context.Context, client Core, releaseIDByVersion map[string]string) (map[string]string, error) {
	idBySlug := make(map[string]string, len(deploymentZoneDefs))
	defBySlug := make(map[string]deploymentZoneDef, len(deploymentZoneDefs))
	firstDeploymentByZone := make(map[string]deploymentDef, len(deploymentZoneDefs))
	for _, d := range deployments {
		if _, ok := firstDeploymentByZone[d.ZoneSlug]; !ok {
			firstDeploymentByZone[d.ZoneSlug] = d
		}
	}

	for _, z := range deploymentZoneDefs {
		defBySlug[z.Slug] = z

		var releaseID *string
		if first, ok := firstDeploymentByZone[z.Slug]; ok {
			id, ok := releaseIDByVersion[first.ReleaseVersion]
			if !ok {
				return nil, fmt.Errorf("zone %q references unknown release %q", z.Slug, first.ReleaseVersion)
			}
			releaseID = &id
		}

		created, err := client.CreateDeploymentZone(ctx, sdk.DeploymentZoneInput{
			Name:        z.Name,
			Slug:        &z.Slug,
			Type:        z.Type,
			Description: z.Description,
			Metadata:    z.metadata(),
			ReleaseID:   releaseID,
		})
		if err != nil {
			return nil, fmt.Errorf("create deployment zone %q: %w", z.Slug, err)
		}
		idBySlug[z.Slug] = deref(created.Id)
	}

	// Replay every deployment after each zone's first one (already recorded
	// above) through Update -- the same path a real rollout takes. A zone
	// with only one entry in `deployments` (Sakura Dedicated) never reaches
	// this branch, which is the point: it's the dataset's "pending upgrade"
	// zone.
	seenZone := make(map[string]bool, len(idBySlug))
	for _, d := range deployments {
		if seenZone[d.ZoneSlug] {
			z := defBySlug[d.ZoneSlug]
			releaseID, ok := releaseIDByVersion[d.ReleaseVersion]
			if !ok {
				return nil, fmt.Errorf("deployment references unknown release %q", d.ReleaseVersion)
			}
			if err := client.UpdateDeploymentZone(ctx, d.ZoneSlug, sdk.DeploymentZoneInput{
				Name:        z.Name,
				Type:        z.Type,
				Description: z.Description,
				Metadata:    z.metadata(),
				ReleaseID:   &releaseID,
			}); err != nil {
				return nil, fmt.Errorf("deploy %q to zone %q: %w", d.ReleaseVersion, d.ZoneSlug, err)
			}
		}
		seenZone[d.ZoneSlug] = true
	}

	return idBySlug, nil
}

// ── Customers & instances ────────────────────────────────────────────────────

func seedCustomersAndInstances(
	ctx context.Context,
	client Core,
	catalogue seededCatalogue,
	zoneIDBySlug map[string]string,
) error {
	for _, c := range customerDefs {
		customer, err := client.CreateCustomer(ctx, sdk.CustomerInput{
			Name:               c.Name,
			Slug:               &c.Slug,
			ExternalCustomerID: c.ExternalCustomerID,
		})
		if err != nil {
			return fmt.Errorf("create customer %q: %w", c.Slug, err)
		}
		customerID := deref(customer.Id)

		// The license attaches to the instance, not the customer: Sakura
		// Tokyo's two instances deliberately resolve two different licenses.
		for _, inst := range c.Instances {
			licenseID, err := catalogue.instanceLicenseID(inst)
			if err != nil {
				return fmt.Errorf("instance %q: %w", inst.Slug, err)
			}
			zoneID, ok := zoneIDBySlug[inst.ZoneSlug]
			if !ok {
				return fmt.Errorf("zone %q not found for instance %q", inst.ZoneSlug, inst.Slug)
			}

			instanceName := fmt.Sprintf("%s %s", c.Name, inst.NameSuffix)
			now := time.Now().UTC()

			if err := client.CreateInstance(ctx, sdk.InstanceInput{
				Name:             instanceName,
				Slug:             &inst.Slug,
				Description:      inst.Description,
				CustomerID:       customerID,
				LicenseID:        licenseID,
				DeploymentZoneID: &zoneID,
				StartLicenseDate: now,
				EndLicenseDate:   now.AddDate(1, 0, 0),
				Metadata:         inst.metadata(),
			}); err != nil {
				return fmt.Errorf("create instance %q: %w", inst.Slug, err)
			}

			if inst.Status != nil {
				if err := client.UpdateInstanceStatus(ctx, inst.Slug, *inst.Status); err != nil {
					return fmt.Errorf("set status for instance %q: %w", inst.Slug, err)
				}
			}
		}
	}
	return nil
}

// ── Usage ─────────────────────────────────────────────────────────────────────

// seedUsage replays each instance's usage history: as many reports as the
// dataset counts, ending on its value, so each counter carries the same
// value and event count the OSS profile writes directly.
func seedUsage(ctx context.Context, client Core, missing map[string]bool) error {
	aggregationBySlug := make(map[string]sdk.EntitlementAggregationMethod, len(entitlementDefs))
	for _, e := range entitlementDefs {
		if e.AggregationMethod != nil {
			aggregationBySlug[e.Slug] = *e.AggregationMethod
		}
	}

	for _, c := range customerDefs {
		for _, inst := range c.Instances {
			for _, entSlug := range usageEntitlementOrder {
				entry, ok := inst.UsageValues[entSlug]
				if !ok {
					continue
				}
				reports, err := usageReports(aggregationBySlug[entSlug], entry)
				if err != nil {
					return fmt.Errorf("replay usage %q/%q: %w", inst.Slug, entSlug, err)
				}
				for _, value := range reports {
					if err := client.ReportUsage(ctx, inst.Slug, entSlug, sdk.UsageReportInput{
						Value:    value,
						Behavior: sdk.Append,
					}); err != nil {
						return fmt.Errorf("report usage %q/%q: %w", inst.Slug, entSlug, err)
					}
				}
			}

			// Per resource, the same replay, one resource after the other.
			// An entitlement this port could not create has none.
			for _, entSlug := range resourceUsageEntitlementOrder {
				resources := inst.ResourceUsageValues[entSlug]
				if len(resources) == 0 || missing[entSlug] {
					continue
				}
				if client.ReportResourceUsage == nil {
					slog.InfoContext(ctx, "demo seed: no usage per resource, this port cannot report it", "instance", inst.Slug, "entitlement", entSlug)
					continue
				}
				for _, resource := range resources {
					reports, err := usageReports(aggregationBySlug[entSlug], usageEntry{Value: resource.Value, EventCount: resource.EventCount})
					if err != nil {
						return fmt.Errorf("replay usage %q/%q/%q: %w", inst.Slug, entSlug, resource.Key, err)
					}
					for _, value := range reports {
						if err := client.ReportResourceUsage(ctx, inst.Slug, entSlug, resource.Key, sdk.UsageReportInput{
							Value:    value,
							Behavior: sdk.Append,
						}); err != nil {
							return fmt.Errorf("report usage %q/%q/%q: %w", inst.Slug, entSlug, resource.Key, err)
						}
					}
				}
			}
		}
	}
	return nil
}

// ── Feature flags ────────────────────────────────────────────────────────────

func seedFeatureFlags(ctx context.Context, client Core) error {
	for _, flag := range featureFlagDefs {
		// Metadata has no omitempty on sdk.FeatureFlag, so a nil map marshals
		// to JSON null -- the schema wants an object, not null. Only
		// order-forecast carries flag-level metadata of its own, its beta
		// stage (random-discount's rollout distribution lives on its targeting
		// instead), so an empty object is the correct value for the rest, not a
		// placeholder.
		if flag.Metadata == nil {
			flag.Metadata = map[string]any{}
		}
		// A flag a Reset kept -- a redeemed voucher grants a variant of it --
		// is taken over as defined here.
		err := client.CreateFeatureFlag(ctx, flag)
		if isConflict(err, "CreateFeatureFlag.SlugConflict") {
			err = client.UpdateFeatureFlag(ctx, flag.Slug, flag)
		}
		if err != nil {
			return fmt.Errorf("create feature flag %q: %w", flag.Slug, err)
		}
	}
	return nil
}

// ── Service accounts ─────────────────────────────────────────────────────────

// serviceAccountDef is a service account the seed creates, and the one token
// it mints on it.
type serviceAccountDef struct {
	Name  string
	Slug  string
	Token sdk.TokenInput
}

// opsTeamAccount is the account the seed acts as. Its token carries the
// console's "Control plane" preset (TOKEN_PRESETS.controlPlane in kaiten's
// app/src/features/service-accounts) plus the three modules the dataset also
// writes -- entitlements, feature flags and metadata fields -- because every
// call after asOpsTeam is made with it, and the API checks each one's scope.
var opsTeamAccount = serviceAccountDef{
	Name: "Ops Team",
	Slug: "ops-team",
	Token: sdk.TokenInput{
		Name: "ops-team-token",
		Scopes: []string{
			scope.Write(scope.Instances),
			scope.Write(scope.Licenses),
			scope.Write(scope.Customers),
			scope.Write(scope.DeploymentZones),
			scope.Write(scope.Releases),
			scope.Write(scope.Components),
			scope.Write(scope.Organizations),
			scope.Write(scope.Tokens),
			scope.Write(scope.Entitlements),
			scope.Write(scope.FeatureFlags),
			scope.Write(scope.MetadataFields),
		},
	},
}

// opsTeamBillingScopes are the two modules the billing catalogue also writes,
// as in the OSS profile; license prices and family settings are write:licenses.
// Ops Team's token carries them only when billing is on: a kaiten older than
// billing refuses a token that names a module it does not know
// (Token.InvalidScopes), which would fail the whole seed.
var opsTeamBillingScopes = []string{scope.Write(scope.Addons), scope.Write(scope.Vouchers)}

// sdkAccount is the one machine account the source dataset calls for, with
// default read/evaluate scopes.
var sdkAccount = serviceAccountDef{
	Name: "SDK",
	Slug: "sdk",
	Token: sdk.TokenInput{
		Name:   "sdk-token",
		Scopes: []string{scope.Read(scope.FeatureFlags), scope.Read(scope.Entitlements)},
	},
}

// asOpsTeam creates or takes over Ops Team as the caller, mints a fresh token,
// and returns a context carrying it for the remaining seed operations.
// Adapters authenticate that credential, not declared scopes. With billing
// on, the token also names the modules of the billing catalogue.
//
// The token's secret lives only in that context: kaiten returns it once and
// stores only its hash, so nothing can persist it, and the next Seed mints a
// fresh one rather than looking this one up.
func asOpsTeam(ctx context.Context, client Core, billing bool) (context.Context, error) {
	caller, ok := principal.FromContext(ctx)
	if !ok {
		return nil, errors.New("act as Ops Team: no caller principal in context")
	}

	def := opsTeamAccount
	if billing {
		def.Token.Scopes = append(slices.Clone(def.Token.Scopes), opsTeamBillingScopes...)
	}
	account, token, err := ensureServiceAccount(ctx, client, def)
	if err != nil {
		return nil, err
	}
	if deref(token.Token) == "" {
		return nil, fmt.Errorf("mint token %q on service account %q: no secret returned", def.Token.Name, def.Slug)
	}

	return principal.ContextWithPrincipal(ctx, &principal.Principal{
		Token:                  *token.Token,
		ExternalOrganizationID: caller.ExternalOrganizationID,
		Subject:                deref(account.ExternalId),
	}), nil
}

// seedServiceAccount creates the "sdk" account and mints its one token. The
// token secret is only ever returned once by CreateToken and is not persisted
// anywhere (same reasoning as kaiten's own seeder: hash and lookup_hash can't
// be precomputed) -- only its id is logged, so an operator tailing logs
// during a demo-org seed can find it in the console.
func seedServiceAccount(ctx context.Context, client Core) error {
	_, token, err := ensureServiceAccount(ctx, client, sdkAccount)
	if err != nil {
		return err
	}

	slog.InfoContext(ctx, "demo seed: minted SDK service account token", "service_account", sdkAccount.Slug, "token_id", deref(token.Id))
	return nil
}

// ensureServiceAccount creates def's account and mints its token. An account
// an earlier Seed created is taken over instead: Reset cannot remove one, the
// API having no endpoint for it. Its token is then minted afresh, after the
// one that Seed left active under the same name is revoked -- a token's name
// is unique among its account's active tokens only.
//
// Only a taken slug is taken over, not any 409: an organization out of service
// accounts answers one too, and that one must fail the seed.
func ensureServiceAccount(ctx context.Context, client Core, def serviceAccountDef) (sdk.ServiceAccount, sdk.PlainToken, error) {
	account, err := client.CreateServiceAccount(ctx, sdk.ServiceAccountInput{
		Name: def.Name,
		Slug: &def.Slug,
	})
	if isConflict(err, "CreateServiceAccount.SlugConflict") {
		account, err = takeOverServiceAccount(ctx, client, def)
	}
	if err != nil {
		return sdk.ServiceAccount{}, sdk.PlainToken{}, fmt.Errorf("create service account %q: %w", def.Slug, err)
	}

	token, err := client.CreateServiceAccountToken(ctx, def.Slug, def.Token)
	if err != nil {
		return sdk.ServiceAccount{}, sdk.PlainToken{}, fmt.Errorf("create token %q on service account %q: %w", def.Token.Name, def.Slug, err)
	}

	return account, token, nil
}

// takeOverServiceAccount returns def's existing account, with the active token
// named def.Token.Name revoked so a fresh one can take its name.
func takeOverServiceAccount(ctx context.Context, client Core, def serviceAccountDef) (sdk.ServiceAccount, error) {
	account, err := client.GetServiceAccount(ctx, def.Slug)
	if err != nil {
		return sdk.ServiceAccount{}, err
	}

	tokens, err := client.ListServiceAccountTokens(ctx, def.Slug)
	if err != nil {
		return sdk.ServiceAccount{}, err
	}
	for _, token := range tokens {
		if token.Name != def.Token.Name || token.RevokedAt != nil {
			continue
		}
		if err := client.RevokeServiceAccountToken(ctx, def.Slug, deref(token.Slug)); err != nil {
			return sdk.ServiceAccount{}, fmt.Errorf("revoke token %q: %w", deref(token.Slug), err)
		}
	}

	return account, nil
}

// Answer is the HTTP status and the problem code kaiten answered with when err
// is its answer, 0 and "" otherwise.
func Answer(err error) (status int, code string) {
	var apiErr *sdk.Error
	if errors.As(err, &apiErr) {
		return apiErr.StatusCode, apiErr.Code
	}
	if status = apiStatus(err); status != 0 {
		code = apierrors.GetCode(err)
	}
	return status, code
}

// apiStatus is the status of kaiten's answer when err is one, and 0 otherwise.
func apiStatus(err error) int {
	var apiErr *sdk.Error
	if errors.As(err, &apiErr) {
		return apiErr.StatusCode
	}
	var coreErr *apierrors.Error
	if errors.As(err, &coreErr) {
		return coreErr.HTTPStatus()
	}
	return 0
}

// isConflict reports whether err is kaiten's 409 with that code: two 409s of
// one call can mean two different things.
func isConflict(err error, code string) bool {
	var apiErr *sdk.Error
	if errors.As(err, &apiErr) {
		return apiErr.StatusCode == http.StatusConflict && apiErr.Code == code
	}
	return apiStatus(err) == http.StatusConflict && apierrors.GetCode(err) == code
}

// gone drops a 404: what Reset deletes may be gone already, deleted by a
// Reset that failed further on.
func gone(err error) error {
	if apiStatus(err) == http.StatusNotFound {
		return nil
	}
	return err
}

func deref[T any](p *T) T {
	var zero T
	if p == nil {
		return zero
	}
	return *p
}
