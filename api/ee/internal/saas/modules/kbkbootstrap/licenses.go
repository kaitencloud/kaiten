package kbkbootstrap

import (
	"fmt"
	"slices"

	"github.com/kaitencloud/kaiten/api/pkg/dogfooding"
	sdk "github.com/kaitencloud/sdk-go"
)

// BetaTesterLicenseSlug is the licence every Kaiten-tracked instance is issued unless
// somebody assigns another: it grants every counter at the unlimited threshold, so
// the vendor meters its early customers without ever gating them.
const BetaTesterLicenseSlug = "beta-tester"

// KaitenLicenseSlug is the licence the vendor's own organization holds. Kaiten runs
// on Kaiten as a customer of itself: its organization is an instance in the KbK like
// any other (see RegisterPlatformInstance), and that instance needs a licence for
// every entitlement report made about it -- the webhook events saas-api counts for it
// included. Unlimited, and never the default.
const KaitenLicenseSlug = "kaiten"

// unlimitedThreshold is the sentinel Core stores for "no limit" -- see
// entitlements/value.UnlimitedThreshold. A granted entitlement is required for
// metering to work at all, so a licence grants every counter rather than leaving
// any of them ungranted.
//
// It is not reachable from a licence's Quotas map on purpose: see License.
const unlimitedThreshold = float64(-1)

// communityLicenseType matches Core's LicenseType enum. sdk-go aliases the type but its value constants live in
// that module's internal/gen package, unreachable from outside it, so a string
// literal is the only way an external caller can set one.
const communityLicenseType = sdk.LicenseType("COMMUNITY")

// Contract is a licence's terms: one JSON object per CONFIG entitlement slug.
type Contract map[string]map[string]any

// License is one commercial package: the row Core creates, plus the value it grants
// each of the catalog's entitlements.
//
// Declared as data, the way Zones, Groups and Catalog are, because the shape of a
// licence is not going to be the thing that changes -- the set of them is. Adding a
// real, metered licence is meant to be an entry in the licenses slice below, not a
// second branch in configureLicenses.
type License struct {
	Name        string
	Slug        string
	Description string
	Type        sdk.LicenseType

	// VersionName labels the licence's first version. Core assigns the number; this
	// is the human name for it.
	VersionName string

	// IsDefault marks the licence an instance is issued when nothing else assigns
	// one. Exactly one licence carries it -- Core would otherwise be picking.
	IsDefault bool

	// Unlimited grants every NUMBER entitlement at unlimitedThreshold. It is
	// mutually exclusive with Quotas: declaring both would silently ignore one.
	Unlimited bool

	// Quotas is the threshold per visible quota, for a licence that actually limits
	// something, unlimited spelled as such. It must cover every gated quota: a
	// create whose entitlement the licence does not grant cannot have its limit
	// verified, so it fails closed with a 503 rather than being allowed through.
	//
	// Hidden counters -- the catalog objects and the platform usage -- are not
	// listed: they are unlimited on every licence, by definition of the catalog.
	Quotas map[string]float64

	// Contract is the value of every CONFIG entitlement, which Unlimited does not
	// decide: a term of the contract has no limit to lift. Required for each one,
	// unlimited licences included.
	Contract Contract

	// Features is the grant of each BOOLEAN capability a metered licence includes.
	// An unlimited licence includes every bootstrap-managed capability; a metered one includes only
	// those listed true here, so a capability nobody sold is never granted by
	// omission. Vouchers and add-ons are always left to manual licence grants.
	Features map[string]bool
}

// unlimitedLicense declares a licence that grants every counter without limit.
func unlimitedLicense(name, slug, description string, isDefault bool, contract Contract) License {
	return License{
		Name:        name,
		Slug:        slug,
		Description: description,
		Type:        communityLicenseType,
		VersionName: "v1",
		IsDefault:   isDefault,
		Unlimited:   true,
		Contract:    contract,
	}
}

// meteredLicense declares a licence that limits the visible quotas. Unused by the
// declared set -- KbK holds the two vendor licences only, and a commercial one is
// somebody's decision in the console or a future declaration here -- and kept
// because the alternative to a constructor nobody calls yet is a second code path
// written under time pressure the day one is needed. Its tests are what keep it
// honest meanwhile.
func meteredLicense(name, slug, description string, licenseType sdk.LicenseType, quotas map[string]float64, contract Contract) License {
	return License{
		Name:        name,
		Slug:        slug,
		Description: description,
		Type:        licenseType,
		VersionName: "v1",
		Quotas:      quotas,
		Contract:    contract,
	}
}

func contract(retentionDays int, tier, channel, hours string, uptime any, usageHistoryMonths int) Contract {
	return Contract{
		AuditRetentionSlug:        {"days": retentionDays},
		SupportTierSlug:           {"tier": tier, "channel": channel, "hours": hours},
		SLAUptimeSlug:             {"target": uptime},
		UsageHistoryRetentionSlug: {"months": usageHistoryMonths},
	}
}

// vendorContract is the terms of the two unlimited licences, which are one licence
// under two names: Beta tester for every beta tester, Kaiten for Kaiten itself.
// Ten years of retention rather than the unlimited sentinel: -1 means "no limit" to
// the entitlement engine, but a retention job reading days would read it as a
// cutoff in the future and keep nothing.
//
// Eighteen months of usage history, the longest any Kaiten tier grants (spec §18.4).
var vendorContract = contract(3650, "pilot", "shared-slack", "business", "best-effort", 18)

// licenses is every licence KbK holds: the vendor's two, Beta tester for every beta
// tester and Kaiten for Kaiten itself.
//
// These slugs identify vendor families. Bootstrap creates an absent family,
// converges its current published version, and retains historical versions.
// Existing non-capability contract drift is refused, never reset or replaced.
var licenses = []License{
	unlimitedLicense(
		"Beta tester",
		BetaTesterLicenseSlug,
		"Every bootstrap-managed feature and unlimited quotas; vouchers and add-ons are granted manually: the license every beta tester's instance is on",
		true,
		vendorContract,
	),
	// The same licence as Beta tester, held by one instance only: the Kaiten
	// organization's, which reports to its own deployment on it.
	unlimitedLicense(
		"Kaiten",
		KaitenLicenseSlug,
		"Every feature of the catalog, every quota unlimited: the license of the Kaiten organization itself",
		false,
		vendorContract,
	),
}

// Licenses returns the licences bootstrap creates, in creation order.
func Licenses() []License {
	return append([]License(nil), licenses...)
}

// LicenseGrant is one entitlement association on one licence: which entitlement,
// and the value it is granted at.
type LicenseGrant struct {
	EntitlementSlug string

	// IsConfig mirrors the entitlement's own type. Core validates a grant against
	// the row it is attached to, so a number on a CONFIG entitlement is a 422, not a
	// coercion.
	IsConfig bool

	// IsBoolean mirrors a BOOLEAN capability; Enabled is its grant.
	IsBoolean bool
	Enabled   bool

	// Threshold is the granted limit of a NUMBER entitlement.
	Threshold float64

	// Config is the granted term when IsConfig is true.
	Config map[string]any
}

// Grants resolves this licence against the entitlement catalog, in catalog order.
//
// Every bootstrap-managed catalog entry gets a grant. Voucher/add-on capabilities
// are deliberately excluded, even on unlimited vendor licences: an operator grants
// them manually. Missing grants keep the licensed console features disabled.
func (l License) Grants(catalog []Entitlement) ([]LicenseGrant, error) {
	if err := l.validate(catalog); err != nil {
		return nil, err
	}

	grants := make([]LicenseGrant, 0, len(catalog))
	for _, entitlement := range catalog {
		if entitlement.Slug == VouchersSlug || entitlement.Slug == AddonsSlug {
			continue // Catalogue-only capabilities: grants are managed manually.
		}
		grant := LicenseGrant{EntitlementSlug: entitlement.Slug, IsConfig: entitlement.IsConfig, IsBoolean: entitlement.IsBoolean}

		switch {
		case entitlement.IsBoolean:
			grant.Enabled = l.Unlimited || l.Features[entitlement.Slug]
		case entitlement.IsConfig:
			grant.Config = l.Contract[entitlement.Slug]
		case l.Unlimited:
			grant.Threshold = unlimitedThreshold
		default:
			// Present for a gated quota (validate has proved it), and absent for a
			// hidden counter, which is unlimited on every licence.
			threshold, ok := l.Quotas[entitlement.Slug]
			if !ok {
				threshold = unlimitedThreshold
			}
			grant.Threshold = threshold
		}

		grants = append(grants, grant)
	}

	return grants, nil
}

// validate rejects the ways a licence entry can be wrong that would otherwise show
// up as a 422 from Core, or worse, as a 503 on somebody's create months later.
func (l License) validate(catalog []Entitlement) error {
	if l.Name == "" || l.Slug == "" || l.Description == "" || l.VersionName == "" {
		return fmt.Errorf("license %q: name, slug, description and version name are all required by Core's create body", l.Slug)
	}
	if l.Type == "" {
		return fmt.Errorf("license %q: type is required", l.Slug)
	}

	if l.Unlimited && len(l.Quotas) > 0 {
		return fmt.Errorf("license %q is unlimited, so its quotas would be ignored: drop them, or drop Unlimited", l.Slug)
	}

	bySlug := make(map[string]Entitlement, len(catalog))
	for _, entitlement := range catalog {
		bySlug[entitlement.Slug] = entitlement
	}

	for slug, threshold := range l.Quotas {
		entitlement, known := bySlug[slug]
		if !known {
			return fmt.Errorf("license %q sets a quota on %q, which is not in the entitlement catalog", l.Slug, slug)
		}
		if entitlement.IsConfig {
			return fmt.Errorf("license %q sets a numeric quota on %q, which is a CONFIG term: give it a value under Contract instead", l.Slug, slug)
		}
		if entitlement.IsBoolean {
			return fmt.Errorf("license %q sets a numeric quota on %q, which is a capability: list it under Features instead", l.Slug, slug)
		}
		if !entitlement.IsUserFacing {
			return fmt.Errorf("license %q sets a quota on %q, which is a hidden counter and unlimited on every license", l.Slug, slug)
		}
		if threshold < 0 && threshold != unlimitedThreshold {
			return fmt.Errorf("license %q sets %q to %v, which is neither a limit nor the unlimited sentinel", l.Slug, slug, threshold)
		}
	}

	for slug := range l.Contract {
		entitlement, known := bySlug[slug]
		if !known {
			return fmt.Errorf("license %q sets a term on %q, which is not in the entitlement catalog", l.Slug, slug)
		}
		if !entitlement.IsConfig {
			return fmt.Errorf("license %q sets a term on %q, which is a NUMBER entitlement: give it a threshold under Quotas instead", l.Slug, slug)
		}
	}
	for slug := range l.Features {
		entitlement, known := bySlug[slug]
		if !known {
			return fmt.Errorf("license %q includes the capability %q, which is not in the entitlement catalog", l.Slug, slug)
		}
		if !entitlement.IsBoolean {
			return fmt.Errorf("license %q lists %q under Features, which is not a capability", l.Slug, slug)
		}
	}
	if l.Unlimited && len(l.Features) > 0 {
		return fmt.Errorf("license %q is unlimited, so it includes every capability: drop its Features", l.Slug)
	}
	for _, entitlement := range catalog {
		if entitlement.IsConfig && len(l.Contract[entitlement.Slug]) == 0 {
			return fmt.Errorf("license %q sets no value for the contract term %q: every license states its terms", l.Slug, entitlement.Slug)
		}
	}

	if l.Unlimited {
		return nil
	}

	// The 503 guard, for the quotas a licence chooses a value for. The hidden gated
	// counters need no entry: Grants grants them unlimited.
	for _, slug := range dogfooding.GatedEntitlementSlugs {
		if entitlement, ok := bySlug[slug]; ok && !entitlement.IsUserFacing {
			continue
		}
		if _, ok := l.Quotas[slug]; !ok {
			return fmt.Errorf("license %q sets no threshold for the gated quota %q: every gated create in an installation on this licence would fail closed with a 503", l.Slug, slug)
		}
	}

	return nil
}

// validateLicenseSet checks the properties no single licence can check about
// itself. Called by Configure, so a bad set fails bootstrap rather than shipping.
func validateLicenseSet(set []License, catalog []Entitlement) error {
	if len(set) == 0 {
		return fmt.Errorf("no licenses declared: an instance with no licence has no entitlements, so every gated create fails closed")
	}

	seen := make(map[string]bool, len(set))
	defaults := make([]string, 0, 1)
	for _, license := range set {
		if seen[license.Slug] {
			return fmt.Errorf("license %q is declared twice", license.Slug)
		}
		seen[license.Slug] = true

		if _, err := license.Grants(catalog); err != nil {
			return err
		}
		if license.IsDefault {
			defaults = append(defaults, license.Slug)
		}
	}

	if len(defaults) != 1 {
		return fmt.Errorf("exactly one license must be the default, found %d: %v", len(defaults), defaults)
	}

	if !slices.ContainsFunc(set, func(license License) bool { return license.Slug == KaitenLicenseSlug && license.Unlimited }) {
		return fmt.Errorf("the %q license must be declared and unlimited: the vendor's own organization is registered on it", KaitenLicenseSlug)
	}

	return nil
}
