package demo

import (
	"encoding/json"
	"fmt"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/featureflag"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/openfeature"
	addoncatalogue "github.com/kaitencloud/kaiten/api/internal/modules/addons/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/period"
	entitlementschema "github.com/kaitencloud/kaiten/api/internal/modules/entitlements/schema"
	"github.com/kaitencloud/kaiten/api/internal/modules/featureflags/schema"
	flagvalidator "github.com/kaitencloud/kaiten/api/internal/modules/featureflags/validator"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/usage"
	licensesdb "github.com/kaitencloud/kaiten/api/internal/modules/licenses/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/prices"
	licenseschema "github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	metadatafieldsdb "github.com/kaitencloud/kaiten/api/internal/modules/metadatafields/infrastructure/db"
	metadatavalidator "github.com/kaitencloud/kaiten/api/internal/modules/metadatafields/validator"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
	"github.com/kaitencloud/kaiten/api/internal/shared/slugutil"
)

func TestEntitlementGroupsCoverAllSampleEntitlements(t *testing.T) {
	groupNamesBySlug := make(map[string]string, len(entitlementGroups))

	for _, group := range entitlementGroups {
		require.NotEmpty(t, group.Name)
		require.NotEmpty(t, group.Slug)
		_, exists := groupNamesBySlug[group.Slug]
		require.Falsef(t, exists, "duplicate entitlement group slug %q", group.Slug)
		groupNamesBySlug[group.Slug] = group.Name
	}

	for _, entitlement := range entitlements {
		require.NotEmptyf(t, entitlement.GroupSlugs, "entitlement %q must belong to at least one group", entitlement.Slug)

		seenGroupSlugs := make(map[string]struct{}, len(entitlement.GroupSlugs))
		for _, groupSlug := range entitlement.GroupSlugs {
			_, exists := seenGroupSlugs[groupSlug]
			require.Falsef(
				t,
				exists,
				"entitlement %q references group %q more than once",
				entitlement.Slug,
				groupSlug,
			)
			seenGroupSlugs[groupSlug] = struct{}{}

			_, exists = groupNamesBySlug[groupSlug]
			require.Truef(
				t,
				exists,
				"entitlement %q references unknown group %q",
				entitlement.Slug,
				groupSlug,
			)
		}
	}
}

// TestEntitlementsArePresentedToCustomers keeps the demo catalogue renderable by
// customer-facing components, which show only user-facing entitlements, in
// display order, with their icon and unit labels: a catalogue without them
// renders as an empty pricing table. Each field passes the validation
// create-entitlement applies, and display orders are distinct, so the order is
// the dataset's rather than the database's.
func TestEntitlementsArePresentedToCustomers(t *testing.T) {
	owners := make(map[int32]string, len(entitlements))
	for _, ent := range entitlements {
		require.Truef(t, ent.UserFacing, "entitlement %q is hidden from customer-facing components", ent.Slug)
		require.NoErrorf(t, entitlementschema.ValidateIcon(ent.Icon), "entitlement %q icon", ent.Slug)
		require.NoErrorf(t, entitlementschema.ValidateUnitsConfiguration(ent.Type, ent.UnitSingular, ent.UnitPlural,
			ent.SaleUnitSingular, ent.SaleUnitPlural, ent.SaleUnitFactor),
			"entitlement %q units", ent.Slug)
		if ent.Type == entitlementschema.Number {
			require.NotNilf(t, ent.UnitSingular, "NUMBER entitlement %q has no unit labels", ent.Slug)
		}

		owner, taken := owners[ent.DisplayOrder]
		require.Falsef(t, taken, "display order %d belongs to both %q and %q", ent.DisplayOrder, owner, ent.Slug)
		owners[ent.DisplayOrder] = ent.Slug
	}
}

// TestUsageRowsFollowTheirEntitlementsResetPeriod guards the window each seeded
// usage row is dated to. A periodic row of a lifetime entitlement claims a
// reset the entitlement does not have, and a lifetime row of a periodic one
// reads as zero. monthly-orders was the first case: its rows were dated to the
// month, from a slug kept beside the definitions, while the entitlement was
// created without a reset period. Both the window a row is dated to and the
// share of it the seed reports (windowShare) now come from the definition, so
// this checks that the window resolves for every row the dataset reports, and that each definition is one create-entitlement
// accepts -- the database refuses the rest, but only once a seed runs.
func TestUsageRowsFollowTheirEntitlementsResetPeriod(t *testing.T) {
	for _, ent := range entitlements {
		// The check create-entitlement runs, on the anchor as written: the
		// seed computes the window from it, so it does not get the default
		// the API would fill in.
		require.NoErrorf(t,
			entitlementschema.ValidateResetConfiguration(ent.Type, ent.AggregationMethod, ent.ResetPeriod, ent.ResetAnchor),
			"entitlement %q", ent.Slug)
	}

	// The seed runs at any time; the dataset's own "today" will do. No
	// entitlement counts from the License's start, so any start will do too.
	now := datasetReferenceDate
	periodic := 0
	for _, cust := range customers {
		for _, inst := range cust.Instances {
			for slug := range inst.UsageValues {
				require.Containsf(t, usageEntitlementOrder, slug,
					"instance %q reports usage of %q, which seedUsageMetrics never reads", inst.Slug, slug)
				ent, ok := entitlementBySlug(slug)
				require.Truef(t, ok, "instance %q reports usage of unknown entitlement %q", inst.Slug, slug)
				require.Truef(t, entitlementschema.IsNumberFamily(ent.Type),
					"instance %q reports usage of %q, a %s entitlement, which takes none", inst.Slug, slug, ent.Type)

				if ent.ResetPeriod == nil {
					continue
				}
				periodic++

				// The seed writes the counter through
				// reportentitlementusagemetric.WriteSnapshot, which dates it in the
				// window that is current when it runs, so the read path takes it
				// for the current window's usage. That window has to resolve.
				_, err := period.Current(now, *ent.ResetPeriod, *ent.ResetAnchor, now)
				require.NoErrorf(t, err, "instance %q: no current window for its %q usage", inst.Slug, slug)
			}
		}
	}
	require.NotZero(t, periodic, "no usage row is periodic any more; this test guards nothing")
}

// TestSakuraTokyoInstancesResolveDifferentLicenses guards the dataset's
// central point: license attaches to the instance, not the customer. Sakura
// Tokyo's two instances must keep resolving two different licenses.
func TestSakuraTokyoInstancesResolveDifferentLicenses(t *testing.T) {
	var sakura customerDef
	found := false
	for _, cust := range customers {
		if cust.Slug == "sakura-tokyo" {
			sakura = cust
			found = true
		}
	}
	require.True(t, found, "sakura-tokyo customer not found")
	require.Lenf(t, sakura.Instances, 2, "expected sakura-tokyo to have two instances")

	licenseNames := make(map[string]struct{}, len(sakura.Instances))
	for _, inst := range sakura.Instances {
		require.NotEmpty(t, inst.LicenseName)
		licenseNames[inst.LicenseName] = struct{}{}
	}
	require.Lenf(t, licenseNames, 2, "sakura-tokyo's two instances must resolve two different licenses, got %v", licenseNames)
}

// TestDeploymentsReferenceKnownZonesAndReleases guards the deployment
// journal against a zone/release slug typo before it ever reaches the
// database (seedDeploymentJournal would otherwise be the first thing to
// notice).
func TestDeploymentsReferenceKnownZonesAndReleases(t *testing.T) {
	knownZones := make(map[string]struct{}, len(deploymentZones))
	for _, dz := range deploymentZones {
		knownZones[dz.Key] = struct{}{}
	}
	knownReleases := make(map[string]struct{}, len(releases))
	for _, rel := range releases {
		knownReleases[rel.Version] = struct{}{}
	}

	for _, d := range deployments {
		_, ok := knownZones[d.ZoneKey]
		require.Truef(t, ok, "deployment references unknown zone %q", d.ZoneKey)
		_, ok = knownReleases[d.ReleaseVersion]
		require.Truef(t, ok, "deployment references unknown release %q", d.ReleaseVersion)
	}
}

// TestReleasesShipOneVersionOfEachComponent guards what each release bundles.
// A release inherits its previous release's components, so one that brings in
// a component's next version has to take out the version it inherited, or it
// ships both: 2026.8.0 once bundled two APIs, two web apps and two delivery
// services, seven components where it has four. The next version also follows
// the one it replaces, so the catalogue shows the chain.
func TestReleasesShipOneVersionOfEachComponent(t *testing.T) {
	bundles, err := releaseBundles()
	require.NoError(t, err)

	// Every component, by slug, in the order the patches create them. A new
	// version may only follow a component created before it, and one of the
	// same name: the next version of something else is not a version.
	components := make(map[string]componentPatch)
	for _, rel := range releases {
		for _, patch := range rel.Patches {
			if patch.Op != opAdd {
				continue
			}
			if patch.PreviousSlug != nil {
				previous, ok := components[*patch.PreviousSlug]
				require.Truef(t, ok, "component %q follows %q, which no earlier patch creates", *patch.Slug, *patch.PreviousSlug)
				require.Equalf(t, *previous.Name, *patch.Name, "component %q follows %q, another component", *patch.Slug, *patch.PreviousSlug)
			}
			components[*patch.Slug] = patch
		}
	}
	nameOf := func(slug string) string { return *components[slug].Name }

	upgrades := 0
	for _, rel := range releases {
		shipped := make(map[string]string, len(bundles[rel.Version])) // component name → slug
		for _, slug := range bundles[rel.Version] {
			other, twice := shipped[nameOf(slug)]
			require.Falsef(t, twice, "release %q ships two versions of %q: %q and %q", rel.Version, nameOf(slug), other, slug)
			shipped[nameOf(slug)] = slug
		}

		// A component the release ships in another version than its previous
		// release did is the successor of the version it replaces.
		if rel.PreviousVersion == "" {
			continue
		}
		for _, inherited := range bundles[rel.PreviousVersion] {
			replacement, kept := shipped[nameOf(inherited)]
			if !kept || replacement == inherited {
				continue
			}
			upgrades++
			require.Equalf(t, ptr.To(inherited), components[replacement].PreviousSlug,
				"release %q replaces %q with %q, which does not follow it", rel.Version, inherited, replacement)
		}
	}
	require.NotZero(t, upgrades, "no release upgrades a component any more; this test guards nothing")
}

// TestDeploymentZoneTypesAreEnvironments keeps a zone's type to the environment
// classes the console labels. `shared` and `dedicated` once sat there; they are
// not environments, and a dedicated zone now says so in its metadata.
func TestDeploymentZoneTypesAreEnvironments(t *testing.T) {
	for _, dz := range deploymentZones {
		require.Containsf(t, []string{"production", "staging", "development"}, dz.Type, "zone %q", dz.Key)
	}
}

// TestLicenseFamiliesAreServable guards the dataset against the two ways it
// could describe a license catalogue the database will refuse or the seeder
// cannot use.
//
// Both are runtime failures otherwise, and late ones: the check constraint
// fires on the INSERT, and the missing-published-version case only surfaces
// when seedCustomersAndInstances asks which license to pin an instance to. This
// catches them without a database, which is what the rest of this file is for.
func TestLicenseFamiliesAreServable(t *testing.T) {
	for _, lic := range licenses {
		t.Run(lic.Name, func(t *testing.T) {
			require.NotEmptyf(t, lic.Versions, "license %q has no versions", lic.Name)

			defaults := 0
			published := 0
			for vi, version := range lic.Versions {
				require.NotEmptyf(t, version.Description,
					"license %q v%d has no description", lic.Name, vi+1)
				require.Containsf(t,
					[]licenseschema.LifecycleState{licenseschema.Draft, licenseschema.Published, licenseschema.Archived},
					version.LifecycleState,
					"license %q v%d has an unknown lifecycle state %q", lic.Name, vi+1, version.LifecycleState)

				if version.LifecycleState == licenseschema.Published {
					published++
				}
				if version.IsDefault {
					defaults++
					// license_default_must_be_published_check.
					require.Equalf(t, licenseschema.Published, version.LifecycleState,
						"license %q v%d is the family default while %s; only a published version may be",
						lic.Name, vi+1, version.LifecycleState)
				}
			}

			// license_family_id_is_default_key.
			require.LessOrEqualf(t, defaults, 1,
				"license %q has %d default versions; a family may have at most one", lic.Name, defaults)
			require.Positivef(t, published,
				"license %q has no published version, so no instance could be pinned to it", lic.Name)
		})
	}
}

// TestInstancesUseKnownLicenses pairs with the above: an instance names a
// license family by name, and possibly one of its versions, which
// seedCustomersAndInstances looks up in what seedLicenses returns. A typo there
// is a seed-time error, and a silent one to read.
func TestInstancesUseKnownLicenses(t *testing.T) {
	knownLicenses := make(map[string]licenseDef, len(licenses))
	for _, lic := range licenses {
		knownLicenses[lic.Name] = lic
	}

	for _, cust := range customers {
		for _, inst := range cust.Instances {
			require.Containsf(t, knownLicenses, inst.LicenseName,
				"instance %q %s references unknown license %q", cust.Name, inst.NameSuffix, inst.LicenseName)
			versions := len(knownLicenses[inst.LicenseName].Versions)
			require.Truef(t, inst.LicenseVersion >= 0 && inst.LicenseVersion <= versions,
				"instance %q %s names v%d of %q, which has %d versions",
				cust.Name, inst.NameSuffix, inst.LicenseVersion, inst.LicenseName, versions)
		}
	}
}

// TestSomeInstancesStayOnOlderVersions keeps in the dataset the instances a
// catalogue with history actually has (S3): one on a version withdrawn from
// sale after it was bought, and one on a published version its
// family does not serve. Without them every instance sits on the version its
// family resolves to, and the console never shows either case.
func TestSomeInstancesStayOnOlderVersions(t *testing.T) {
	onArchived, offDefault := false, false
	for _, lic := range licenses {
		for _, cust := range customers {
			for _, inst := range cust.Instances {
				if inst.LicenseName != lic.Name || inst.LicenseVersion == 0 {
					continue
				}
				version := lic.Versions[inst.LicenseVersion-1]
				switch {
				case version.LifecycleState == licenseschema.Archived:
					onArchived = true
				case version.LifecycleState == licenseschema.Published && !version.IsDefault && hasDefault(lic):
					offDefault = true
				}
			}
		}
	}

	require.True(t, onArchived, "no instance stays on an archived version")
	require.True(t, offDefault, "no instance runs a published version its family does not put forward")
}

// TestWithdrawnVersionsDoNotDecideTheirFamily guards the order seedLicenses
// relies on. A version an instance is pinned to is archived only after the
// instances exist, so it is still on sale when the family is resolved. That
// resolution must not land on it -- the family's default, or a newer published
// version, has to outrank it -- or the family's other instances would be pinned
// to a version that is withdrawn a moment later.
func TestWithdrawnVersionsDoNotDecideTheirFamily(t *testing.T) {
	for _, lic := range licenses {
		for vi, version := range lic.Versions {
			if version.LifecycleState != licenseschema.Archived || !pinnedToVersion(lic.Name, vi) {
				continue
			}
			newerPublished := false
			for _, later := range lic.Versions[vi+1:] {
				if later.LifecycleState == licenseschema.Published {
					newerPublished = true
				}
			}
			require.Truef(t, hasDefault(lic) || newerPublished,
				"license %q v%d is archived after its instances exist, and nothing outranks it meanwhile", lic.Name, vi+1)
		}
	}
}

func hasDefault(lic licenseDef) bool {
	for _, version := range lic.Versions {
		if version.IsDefault {
			return true
		}
	}
	return false
}

var (
	familySlugEquals = regexp.MustCompile(`__kaiten\.license\.familySlug\s*==\s*'([^']*)'`)
	familySlugIn     = regexp.MustCompile(`__kaiten\.license\.familySlug\s+in\s+\[([^\]]*)\]`)
)

// TestFlagRulesTargetProductsByFamily keeps the demo's license rules on the
// fact that survives a new version (F1). __kaiten.license.slug names one
// version, so a rule reading it for a product stops matching once the product
// is revised: these rules matched nothing while the facts had no family.
// Every rule also lints against this dataset's catalogue, and names only
// families it has. One flag names a version on purpose, for the console to
// point out, and it is the only one.
func TestFlagRulesTargetProductsByFamily(t *testing.T) {
	known := targetingCatalogue()
	families := make(map[string]struct{}, len(licenses))
	for _, lic := range licenses {
		families[lic.Slug] = struct{}{}
	}

	named := 0
	var naming []string
	for _, flag := range featureFlags(datasetReferenceDate) {
		for _, targeting := range flag.Targetings {
			rule := targeting.GetRule().Value
			require.NoErrorf(t, featureflag.LintTargetingRule(rule, known), "flag %q: %s", flag.Slug, rule)
			if strings.Contains(rule, "__kaiten.license.slug") {
				naming = append(naming, flag.Slug)
			}

			var slugs []string
			for _, match := range familySlugEquals.FindAllStringSubmatch(rule, -1) {
				slugs = append(slugs, match[1])
			}
			for _, match := range familySlugIn.FindAllStringSubmatch(rule, -1) {
				for _, item := range strings.Split(match[1], ",") {
					slugs = append(slugs, strings.Trim(strings.TrimSpace(item), "'"))
				}
			}
			for _, slug := range slugs {
				require.Containsf(t, families, slug, "flag %q names %q, which is no license family of the dataset", flag.Slug, slug)
				named++
			}
		}
	}
	require.Positive(t, named, "no demo rule targets a license family")
	require.Equal(t, []string{versionRuleFlagSlug}, naming,
		"the flags that target one license version; the others target the product with __kaiten.license.familySlug")
}

// TestLicenseSlugsAreFixedAndDistinct pins the catalogue's addresses: the same
// on every seed, and one per version. Each family slug has to be a valid slug,
// and no version's slug -- the family's own for the first, {slug}-v{n} after
// -- may be another's: a family slugged "premium-v2" would take the address of
// Premium's second version and fail the seed.
func TestLicenseSlugsAreFixedAndDistinct(t *testing.T) {
	owners := make(map[string]string)
	for _, lic := range licenses {
		_, err := slugutil.New(lic.Slug)
		require.NoErrorf(t, err, "license %q has an invalid slug %q", lic.Name, lic.Slug)

		for vi := range lic.Versions {
			slug := lic.Slug
			if vi > 0 {
				slug = fmt.Sprintf("%s-v%d", lic.Slug, vi+1)
			}
			owner, taken := owners[slug]
			require.Falsef(t, taken, "slug %q belongs to both %q and %q", slug, owner, lic.Name)
			owners[slug] = lic.Name
		}
	}
}

// TestReleaseSlugsAreFixedAndDistinct pins the releases' addresses, as
// TestLicenseSlugsAreFixedAndDistinct pins the catalogue's: one valid slug per
// release, the same on every seed, so a link to a release keeps working after a
// reseed.
func TestReleaseSlugsAreFixedAndDistinct(t *testing.T) {
	owners := make(map[string]string, len(releases))
	for _, rel := range releases {
		_, err := slugutil.New(rel.Slug)
		require.NoErrorf(t, err, "release %q has an invalid slug %q", rel.Version, rel.Slug)

		owner, taken := owners[rel.Slug]
		require.Falsef(t, taken, "slug %q belongs to both %q and %q", rel.Slug, owner, rel.Version)
		owners[rel.Slug] = rel.Version
	}
}

// TestSomeFamilyPutsAnOlderVersionForward keeps in the catalogue the case the
// default exists for: a family whose default is a published version older
// than its highest published one. Without it every family resolves to the same
// version with or without its default, and the demo cannot show that the
// default wins.
func TestSomeFamilyPutsAnOlderVersionForward(t *testing.T) {
	for _, lic := range licenses {
		highestPublished, defaultIdx := -1, -1
		for vi, version := range lic.Versions {
			if version.LifecycleState == licenseschema.Published {
				highestPublished = vi
			}
			if version.IsDefault {
				defaultIdx = vi
			}
		}
		if defaultIdx >= 0 && defaultIdx < highestPublished {
			return
		}
	}
	t.Fatal("no license family has its default on a published version older than its highest published one")
}

// TestVersionGrantsOnlyOverrideWhatTheFamilyGrants keeps a version's grants a
// variation on its family's rather than a catalogue of their own: every
// license has grants, on known entitlements, and a version may only change the
// value of an entitlement its family already grants.
func TestVersionGrantsOnlyOverrideWhatTheFamilyGrants(t *testing.T) {
	known := make(map[string]struct{}, len(entitlements))
	for _, ent := range entitlements {
		known[ent.Slug] = struct{}{}
	}

	require.Len(t, licenseEntitlementValues, len(licenses), "every license, and only those, has grants")
	for _, lic := range licenses {
		base, ok := licenseEntitlementValues[lic.Name]
		require.Truef(t, ok, "license %q has no grants", lic.Name)
		for slug := range base {
			require.Containsf(t, known, slug, "license %q grants unknown entitlement %q", lic.Name, slug)
		}
		for vi, version := range lic.Versions {
			for slug := range version.Grants {
				require.Containsf(t, base, slug,
					"license %q v%d overrides %q, which its family does not grant", lic.Name, vi+1, slug)
			}
		}
	}
}

// TestRevisedFamiliesChangeWhatTheyGrant keeps a version history from being a
// change of description alone: a family with several versions has at least one
// that grants something the first does not, which is what comparing two
// versions in the console has to show.
func TestRevisedFamiliesChangeWhatTheyGrant(t *testing.T) {
	for _, lic := range licenses {
		if len(lic.Versions) < 2 {
			continue
		}
		first := versionGrants(lic, 0)
		changed := false
		for vi := 1; vi < len(lic.Versions); vi++ {
			if !reflect.DeepEqual(first, versionGrants(lic, vi)) {
				changed = true
			}
		}
		require.Truef(t, changed, "every version of license %q grants the same thing", lic.Name)
	}
}

// TestOnlyADraftWithholdsAGrant keeps what runs untouched by the matrix's
// story: a version may leave out one of its family's grants only while it is a
// draft no instance is pinned to, and only one its family grants and it does
// not override.
func TestOnlyADraftWithholdsAGrant(t *testing.T) {
	withheld := 0
	for _, lic := range licenses {
		for vi, version := range lic.Versions {
			if len(version.Withholds) == 0 {
				continue
			}
			require.Equalf(t, licenseschema.Draft, version.LifecycleState,
				"license %q v%d withholds a grant while %s", lic.Name, vi+1, version.LifecycleState)
			require.Falsef(t, pinnedToVersion(lic.Name, vi), "license %q v%d withholds a grant an instance runs on", lic.Name, vi+1)
			for _, slug := range version.Withholds {
				require.Containsf(t, licenseEntitlementValues[lic.Name], slug,
					"license %q v%d withholds %q, which its family does not grant", lic.Name, vi+1, slug)
				require.NotContainsf(t, version.Grants, slug, "license %q v%d both overrides and withholds %q", lic.Name, vi+1, slug)
				require.NotContainsf(t, versionGrants(lic, vi), slug, "license %q v%d still grants %q", lic.Name, vi+1, slug)
				withheld++
			}
		}
	}
	require.Equal(t, 1, withheld, "one cell is left empty, the one to decide")
}

// TestLicenseNotesFollowTheMatrixRules checks the notes against the rules the
// API enforces (updatelicenseentitlementnotes, entitlementnotes), so a change
// to the dataset that breaks one fails here rather than halfway through a seed:
// a note names a known entitlement once per version, holds a text within the
// bound, and "to decide" sits on a draft, beside no grant. A draft holding one
// cannot be published, so the dataset's drafts must stay drafts.
func TestLicenseNotesFollowTheMatrixRules(t *testing.T) {
	type cell struct{ license, entitlement string }
	var texts, onPublished []cell
	var toDecide []cell

	for _, lic := range licenses {
		for vi, version := range lic.Versions {
			slug := versionSlug(lic, vi)
			grants := versionGrants(lic, vi)
			seen := map[string]bool{}
			for _, note := range version.Notes {
				ent, ok := entitlementBySlug(note.EntitlementSlug)
				require.Truef(t, ok, "%s has a note on unknown entitlement %q", slug, note.EntitlementSlug)
				require.Falsef(t, seen[note.EntitlementSlug], "%s has two notes on %q", slug, note.EntitlementSlug)
				seen[note.EntitlementSlug] = true

				require.NotEqualf(t, entitlementschema.NumberAICredit, ent.Type,
					"%s %s: an AI credit cell is hidden while AI credits are off", slug, note.EntitlementSlug)
				require.Equalf(t, strings.TrimSpace(note.Note), note.Note, "%s %s: the API stores the note trimmed", slug, note.EntitlementSlug)
				require.NotEmptyf(t, note.Note, "%s %s: every seeded note says something", slug, note.EntitlementSlug)
				require.LessOrEqualf(t, len([]rune(note.Note)), licenseschema.EntitlementNoteMaxLength, "%s %s", slug, note.EntitlementSlug)
				require.NotContainsf(t, note.Note, "\x00", "%s %s", slug, note.EntitlementSlug)

				if note.ToDecide {
					require.Equalf(t, licenseschema.Draft, version.LifecycleState,
						"%s %s: only a draft has cells to decide", slug, note.EntitlementSlug)
					require.NotContainsf(t, grants, note.EntitlementSlug,
						"%s %s: the version grants it, and a grant decides its cell", slug, note.EntitlementSlug)
					toDecide = append(toDecide, cell{slug, note.EntitlementSlug})
					continue
				}
				texts = append(texts, cell{slug, note.EntitlementSlug})
				if version.LifecycleState == licenseschema.Published {
					onPublished = append(onPublished, cell{slug, note.EntitlementSlug})
				}
			}
		}
	}

	require.Equal(t, []cell{{"premium-v3", "delivery-drivers"}}, toDecide, "exactly one cell to decide, on Premium's draft")
	require.GreaterOrEqual(t, len(texts), 3, "the matrix shows a few notes")
	require.LessOrEqual(t, len(texts), 5, "the matrix shows a few notes")
	require.GreaterOrEqual(t, len(onPublished), 2, "a note's text may sit on a published version too")
}

// TestTheCombinedEntitlementSumsSummableSourcesOnOneWindow checks Monthly
// Activity against the rules create-entitlement keeps (combined.Resolve,
// resolveUsageSource), so a change to the dataset that breaks one fails here
// rather than halfway through a seed: two or more distinct sources, each a
// NUMBER that is not combined and counts per instance, aggregated by SUM or
// COUNT, all on one window, which the combined entitlement names as its own. It
// is a figure to show: no License grants it and no instance reports on it.
func TestTheCombinedEntitlementSumsSummableSourcesOnOneWindow(t *testing.T) {
	var combined []string
	for _, ent := range entitlements {
		if ent.UsageSource == nil || *ent.UsageSource != entitlementschema.CombinedUsage {
			require.Emptyf(t, ent.Sources, "%q names sources and is not combined", ent.Slug)
			continue
		}
		combined = append(combined, ent.Slug)

		require.Equal(t, entitlementschema.Number, ent.Type, ent.Slug)
		require.NoError(t, entitlementschema.ValidateUsageSourceConfiguration(ent.Type, ent.UsageSource), ent.Slug)
		require.NoError(t, entitlementschema.ValidateLimitScope(ent.Type, ent.UsageSource, ent.LimitScope), ent.Slug)
		require.Equalf(t, entitlementschema.Sum, *ent.AggregationMethod, "%q: a combined entitlement is a SUM", ent.Slug)
		_, err := entitlementschema.ValidateCombinedSources(ent.Sources)
		require.NoError(t, err, ent.Slug)

		for _, source := range ent.Sources {
			src, ok := entitlementBySlug(source.EntitlementSlug)
			require.Truef(t, ok, "%q sums unknown entitlement %q", ent.Slug, source.EntitlementSlug)
			require.Truef(t, entitlementschema.IsNumberFamily(src.Type), "%q sums %q, a %s", ent.Slug, src.Slug, src.Type)
			require.Nilf(t, src.UsageSource, "%q sums %q, which is combined itself", ent.Slug, src.Slug)
			require.Nilf(t, src.LimitScope, "%q sums %q, which counts per resource", ent.Slug, src.Slug)
			require.Containsf(t, []entitlementschema.AggregationMethod{entitlementschema.Sum, entitlementschema.Count}, *src.AggregationMethod,
				"%q sums %q, aggregated by %s", ent.Slug, src.Slug, *src.AggregationMethod)
			require.Equalf(t, ent.ResetPeriod, src.ResetPeriod, "%q and its source %q are on two windows", ent.Slug, src.Slug)
			require.Equalf(t, ent.ResetAnchor, src.ResetAnchor, "%q and its source %q are on two windows", ent.Slug, src.Slug)
		}

		for _, lic := range licenses {
			for vi := range lic.Versions {
				require.NotContainsf(t, versionGrants(lic, vi), ent.Slug, "%s grants %q, which is computed", versionSlug(lic, vi), ent.Slug)
			}
		}
		for _, cust := range customers {
			for _, inst := range cust.Instances {
				require.NotContainsf(t, inst.UsageValues, ent.Slug, "%q reports on %q, which is computed", inst.Slug, ent.Slug)
				require.NotContainsf(t, inst.ResourceUsageValues, ent.Slug, "%q reports on %q, which is computed", inst.Slug, ent.Slug)
			}
		}
		require.NotContains(t, usageEntitlementOrder, ent.Slug)
	}
	require.Equal(t, []string{"monthly-activity"}, combined)

	activity, _ := entitlementBySlug("monthly-activity")
	require.Equal(t, []entitlementschema.EntitlementSource{
		{EntitlementSlug: "monthly-orders", Weight: "1"},
		{EntitlementSlug: "monthly-reservations", Weight: "0.5"},
	}, activity.Sources)
}

// TestPerResourceUsageStaysWithinWhatEachLicenseGrants checks Tables per
// Location and its counters: a NUMBER counting per resource is no source of a
// combined entitlement and is metered by no price, its usage is written per
// resource only, each instance has one counter per location it has, under a key
// the API accepts, and each counter is within what the instance's License
// grants -- one of them at the limit, which is what "each measured against the
// same limit" looks like in the console.
func TestPerResourceUsageStaysWithinWhatEachLicenseGrants(t *testing.T) {
	var perResource []string
	for _, ent := range entitlements {
		if ent.LimitScope == nil || *ent.LimitScope != entitlementschema.LimitScopeResource {
			continue
		}
		perResource = append(perResource, ent.Slug)
		require.Equal(t, entitlementschema.Number, ent.Type, ent.Slug)
		require.NoError(t, entitlementschema.ValidateLimitScope(ent.Type, ent.UsageSource, ent.LimitScope), ent.Slug)
		require.Contains(t, resourceUsageEntitlementOrder, ent.Slug)
		require.NotContains(t, usageEntitlementOrder, ent.Slug, "a per-resource counter is written per resource")
		for _, other := range entitlements {
			for _, source := range other.Sources {
				require.NotEqualf(t, ent.Slug, source.EntitlementSlug, "%q sums %q, which counts per resource", other.Slug, ent.Slug)
			}
		}
		for _, lic := range licenses {
			for _, version := range lic.Versions {
				for _, price := range version.Prices {
					require.NotEqualf(t, ent.Slug, price.MeteredEntitlementSlug, "a price of %q meters %q", lic.Name, ent.Slug)
				}
			}
		}
	}
	require.Equal(t, []string{"tables-per-location"}, perResource)

	atLimit := 0
	for _, cust := range customers {
		for _, inst := range cust.Instances {
			grants := instanceGrants(t, inst)
			for _, slug := range resourceUsageEntitlementOrder {
				resources := inst.ResourceUsageValues[slug]
				require.Lenf(t, resources, int(inst.UsageValues["locations"].Value),
					"%q has a %s counter for each of its locations", inst.Slug, slug)
				limit, _ := numberGrant(t, grants[slug])
				seen := map[string]bool{}
				for _, resource := range resources {
					require.Truef(t, usage.ValidResourceKey(resource.Key), "%q: resource key %q", inst.Slug, resource.Key)
					require.Equalf(t, strings.ToLower(resource.Key), resource.Key, "%q: resource key %q", inst.Slug, resource.Key)
					require.Falsef(t, seen[resource.Key], "%q has two counters for %q", inst.Slug, resource.Key)
					seen[resource.Key] = true
					require.Positivef(t, resource.EventCount, "%q %s", inst.Slug, resource.Key)
					require.LessOrEqualf(t, float64(resource.Value), limit,
						"%q %s: %d, above the %v its License grants", inst.Slug, resource.Key, resource.Value, limit)
					if float64(resource.Value) == limit {
						atLimit++
					}
				}
			}
			for slug := range inst.ResourceUsageValues {
				require.Containsf(t, resourceUsageEntitlementOrder, slug, "%q has resource counters for %q, which seedUsageMetrics never reads", inst.Slug, slug)
			}
		}
	}
	require.Positive(t, atLimit, "one resource sits at its limit")
}

// TestMonthlyReservationsAreReportedBesideOrders keeps the combined figure
// meaningful: every instance that reports orders reports reservations too,
// within what its License accepts, so that Monthly Activity sums two counters
// everywhere it is read.
func TestMonthlyReservationsAreReportedBesideOrders(t *testing.T) {
	for _, cust := range customers {
		for _, inst := range cust.Instances {
			orders, hasOrders := inst.UsageValues["monthly-orders"]
			reservations, hasReservations := inst.UsageValues["monthly-reservations"]
			require.Equalf(t, hasOrders, hasReservations, "%q reports orders without reservations, or the reverse", inst.Slug)
			if !hasOrders {
				continue
			}
			require.Positivef(t, orders.Value, inst.Slug)
			limit, overage := numberGrant(t, instanceGrants(t, inst)["monthly-reservations"])
			require.LessOrEqualf(t, float64(reservations.at(1).Value), limit*(1+float64(overage)/100), "%q reservations", inst.Slug)
			require.Positivef(t, reservations.EventCount, inst.Slug)
		}
	}
}

// instanceGrants is what the version inst runs on grants: the one it names, or
// the one its family resolves to -- its default, else its highest published.
func instanceGrants(t *testing.T, inst instanceDef) map[string]entitlementGrant {
	t.Helper()
	for _, lic := range licenses {
		if lic.Name != inst.LicenseName {
			continue
		}
		if inst.LicenseVersion > 0 {
			return versionGrants(lic, inst.LicenseVersion-1)
		}
		resolved := -1
		for vi, version := range lic.Versions {
			if version.IsDefault {
				return versionGrants(lic, vi)
			}
			if version.LifecycleState == licenseschema.Published {
				resolved = vi
			}
		}
		require.GreaterOrEqualf(t, resolved, 0, "license %q serves no version", lic.Name)
		return versionGrants(lic, resolved)
	}
	t.Fatalf("instance %q names unknown license %q", inst.Slug, inst.LicenseName)
	return nil
}

// numberGrant is a NUMBER grant's limit and overage allowance.
func numberGrant(t *testing.T, grant entitlementGrant) (float64, int32) {
	t.Helper()
	require.Equal(t, "number", grant.Value["type"])
	require.NotNil(t, grant.LimitCapExceededOveragePercent)
	var limit float64
	switch v := grant.Value["value"].(type) {
	case int32:
		limit = float64(v)
	case int:
		limit = float64(v)
	case float64:
		limit = v
	default:
		t.Fatalf("grant value %v is no number", v)
	}
	require.Positive(t, limit, "a limited grant")
	return limit, *grant.LimitCapExceededOveragePercent
}

// The billing tests below pin the catalogue that the documentation and its
// captures show, so that the three tell one story: a change here that they do
// not make is a test to change on purpose.

// versionSlug is the slug of version vi of lic: the family's own for the
// first, {slug}-v{n} after.
func versionSlug(lic licenseDef, vi int) string {
	if vi == 0 {
		return lic.Slug
	}
	return fmt.Sprintf("%s-v%d", lic.Slug, vi+1)
}

// describePrice is a price as these tests compare it. A metered price bills
// per the sale unit of its entitlement, which the API reads back with it.
func describePrice(p prices.Draft) string {
	period := p.MeteredEntitlementSlug
	if p.BillingPeriod != nil {
		period = *p.BillingPeriod
	}
	described := fmt.Sprintf("%s: %s %s %s %s", *p.DisplayLabel, p.BillingModel, p.BillingTiming, period, p.UnitAmountDecimal)
	if ent, ok := entitlementBySlug(p.MeteredEntitlementSlug); ok && ent.SaleUnitSingular != nil {
		described += fmt.Sprintf(" per %s/%s x%g", *ent.SaleUnitSingular, *ent.SaleUnitPlural, *ent.SaleUnitFactor)
	}
	if p.IsDefault {
		described += " default"
	}
	return described
}

// TestLicensePricesFollowTheCaptures pins each version's prices, in euro cents.
// Each passes the checks CreateLicensePrice makes before reading anything, and
// a FREE version's are 0. An archived version takes no new price, so a priced
// version that ends archived must be one seedLicensePricing still finds on sale.
func TestLicensePricesFollowTheCaptures(t *testing.T) {
	standard := []string{
		"Standard, monthly: FLAT_FEE ADVANCE MONTHLY 4900 default",
		"Standard, yearly: FLAT_FEE ADVANCE ANNUAL 49000 default",
		"Orders above the allowance: OVERAGE ARREARS monthly-orders 50 per order/orders x1",
	}
	want := map[string][]string{
		"starter":     {"Starter: FLAT_FEE ADVANCE MONTHLY 0 default"},
		"standard":    standard,
		"standard-v2": standard,
		"premium": {
			"Premium, monthly: FLAT_FEE ADVANCE MONTHLY 24000 default",
			"Orders above the allowance: OVERAGE ARREARS monthly-orders 15 per order/orders x1",
		},
		"premium-v2": {
			"Premium, yearly: FLAT_FEE ADVANCE ANNUAL 290000 default",
			"Premium, monthly: FLAT_FEE ADVANCE MONTHLY 29000 default",
			"Orders above the allowance: OVERAGE ARREARS monthly-orders 15 per order/orders x1",
		},
		"premium-v3": nil,
	}

	got := make(map[string][]string)
	for _, lic := range licenses {
		for vi, version := range lic.Versions {
			slug := versionSlug(lic, vi)
			got[slug] = nil
			for _, price := range version.Prices {
				_, amount, err := price.Shape("CreateLicensePrice")
				require.NoErrorf(t, err, "%s: %s", slug, describePrice(price))
				require.NoErrorf(t, prices.RefuseAboveZeroOnFree("CreateLicensePrice", licensesdb.PricingType(lic.PricingType), amount),
					"%s: %s", slug, describePrice(price))
				got[slug] = append(got[slug], describePrice(price))
			}
			if len(version.Prices) > 0 && version.LifecycleState == licenseschema.Archived {
				require.Truef(t, pinnedToVersion(lic.Name, vi), "%s is priced, and archived before seedLicensePricing runs", slug)
			}
		}
	}
	require.Equal(t, want, got)
}

// TestLicenseFamiliesAreSoldAsInTheCaptures pins how each family is sold:
// Starter free and the fallback of the two others, Standard online, Premium on
// request through its sales page; all three in the public catalogue. A
// fallback must be another FREE family (UpdateLicenseFamily.InvalidFallback).
func TestLicenseFamiliesAreSoldAsInTheCaptures(t *testing.T) {
	pricingTypes := make(map[string]licenseschema.PricingType, len(licenses))
	got := make(map[string]string, len(licenses))
	for _, lic := range licenses {
		pricingTypes[lic.Slug] = lic.PricingType
		described := string(lic.PricingType)
		if lic.SelfServeCtaURL != nil {
			require.NoError(t, licenseschema.ValidateSelfServeCtaURL("CreateLicense", *lic.SelfServeCtaURL))
			described += " via " + *lic.SelfServeCtaURL
		}
		if lic.Public {
			described += ", public"
		}
		if lic.Fallback != nil {
			described += ", falls back to " + *lic.Fallback
		}
		got[lic.Slug] = described
	}
	require.Equal(t, map[string]string{
		"starter":  "FREE, public",
		"standard": "PAID, public, falls back to starter",
		"premium":  "CUSTOM via https://kaiten-sushi.example/contact-sales, public, falls back to starter",
	}, got)

	for _, lic := range licenses {
		if lic.Fallback != nil {
			require.NotEqual(t, lic.Slug, *lic.Fallback)
			require.Equalf(t, licenseschema.PricingTypeFree, pricingTypes[*lic.Fallback], "%s falls back to %q", lic.Slug, *lic.Fallback)
		}
	}
}

// TestAddonsFollowTheCaptures pins the two add-ons: their version, prices and
// grants, the license families they fit, and which one the public catalogue
// lists. What they name must be in the dataset.
func TestAddonsFollowTheCaptures(t *testing.T) {
	families := make([]string, 0, len(licenses))
	for _, lic := range licenses {
		families = append(families, lic.Slug)
	}

	got := make(map[string][]string, len(addons))
	for _, addon := range addons {
		slug := *addon.Addon.Slug
		_, err := slugutil.New(slug)
		require.NoError(t, err)
		require.NoError(t, addoncatalogue.ValidateMaxQuantity("CreateAddon", addon.Addon.MaxQuantity))

		described := []string{fmt.Sprintf("%s: %s, max %d, default %t",
			addon.Addon.Name, *addon.Addon.VersionName, *addon.Addon.MaxQuantity, addon.Addon.IsDefault)}
		for _, price := range addon.Prices {
			_, _, err := price.Shape("CreateAddonPrice")
			require.NoError(t, err)
			described = append(described, describePrice(price))
		}
		for _, grant := range addon.Grants {
			_, ok := entitlementBySlug(grant.EntitlementSlug)
			require.Truef(t, ok, "%s grants unknown entitlement %q", slug, grant.EntitlementSlug)
			described = append(described, fmt.Sprintf("%s %s %v", grant.OverrideBehavior, grant.EntitlementSlug, grant.Value["value"]))
		}
		for _, family := range addon.Compatible {
			require.Containsf(t, families, family, "%s fits unknown license family %q", slug, family)
		}
		described = append(described, "fits "+strings.Join(addon.Compatible, ", "))
		if addon.Public {
			described = append(described, "public")
		}
		got[slug] = described
	}
	require.Equal(t, map[string][]string{
		"extra-delivery-drivers": {
			"Extra delivery drivers: Packs of five, max 10, default true",
			"Extra delivery drivers, monthly: FLAT_FEE ADVANCE MONTHLY 1900 default",
			"Extra delivery drivers, yearly: FLAT_FEE ADVANCE ANNUAL 19000 default",
			"ADD delivery-drivers 5",
			"fits standard, premium",
			"public",
		},
		"priority-support": {
			"Priority support: Two-hour response, max 1, default true",
			"Priority support, monthly: FLAT_FEE ADVANCE MONTHLY 9900 default",
			"Priority support, yearly: FLAT_FEE ADVANCE ANNUAL 99000 default",
			"OVERRIDE support-tier map[channels:[email slack phone] response_sla_hours:2 tier:priority]",
			"fits premium",
		},
	}, got)
}

// TestVouchersFollowTheCaptures pins the five vouchers the seed publishes:
// type, code, duration, bounds, discount, grants and flag grants, and the
// license versions they apply to. What they name must be in the dataset: the
// versions, the entitlements a grant changes, and a flag with its variant.
func TestVouchersFollowTheCaptures(t *testing.T) {
	versions := make([]string, 0)
	for _, lic := range licenses {
		for vi := range lic.Versions {
			versions = append(versions, versionSlug(lic, vi))
		}
	}

	flags := featureFlags(datasetReferenceDate)
	got := make([]string, 0, len(vouchers))
	for _, voucher := range vouchers {
		d := voucher.Draft
		parts := []string{*d.Code, d.VoucherType, d.Duration}
		if d.DurationInPeriods != nil {
			parts = append(parts, fmt.Sprintf("x%d", *d.DurationInPeriods))
		}
		if d.MaxRedemptions != nil {
			parts = append(parts, fmt.Sprintf("max %d", *d.MaxRedemptions))
		}
		if d.ExpiresAt != nil {
			parts = append(parts, "expires "+d.ExpiresAt.Format(time.RFC3339))
		}
		if d.PriceDiscountType != nil {
			parts = append(parts, *d.PriceDiscountValue, *d.PriceDiscountType)
			if d.Currency != nil {
				parts = append(parts, *d.Currency)
			}
			parts = append(parts, "on", *d.PriceAppliesTo)
		}
		for _, grant := range d.Grants {
			_, ok := entitlementBySlug(grant.EntitlementSlug)
			require.Truef(t, ok, "%s grants unknown entitlement %q", *d.Code, grant.EntitlementSlug)
			parts = append(parts, grant.ModifierType, *grant.ModifierValue, grant.EntitlementSlug)
		}
		for _, grant := range d.FlagGrants {
			i := slices.IndexFunc(flags, func(flag schema.FeatureFlag) bool { return flag.Slug == grant.FlagSlug })
			require.GreaterOrEqualf(t, i, 0, "%s grants unknown flag %q", *d.Code, grant.FlagSlug)
			require.Truef(t, slices.ContainsFunc(flags[i].Variants, func(v schema.Variant) bool { return v.Name == grant.Variant }),
				"%s grants %q, which flag %q does not have", *d.Code, grant.Variant, grant.FlagSlug)
			parts = append(parts, grant.FlagSlug+"="+grant.Variant)
		}
		for _, slug := range voucher.ApplicableLicenses {
			require.Containsf(t, versions, slug, "%s applies to unknown license %q", *d.Code, slug)
		}
		if len(voucher.ApplicableLicenses) > 0 {
			parts = append(parts, "for "+strings.Join(voucher.ApplicableLicenses, ","))
		}
		got = append(got, strings.Join(parts, " "))
	}
	require.Equal(t, []string{
		"WELCOME20 PRICE REPEATING x3 max 200 20 PERCENTAGE on LICENSE_BASE for standard,standard-v2",
		"PEAK-SEASON ENTITLEMENT_BOOST REPEATING x1 max 25 ADD 200 monthly-orders for premium,premium-v2",
		"TRACKING-PILOT FLAG_GRANT REPEATING x2 delivery-tracking-enabled=on for starter",
		"NEW-LOCATION COMPOSITE REPEATING x3 max 100 10 PERCENTAGE on LICENSE_BASE ADD 2 delivery-drivers for standard,standard-v2",
		"SUMMER-FESTIVAL PRICE ONE_TIME expires 2026-08-31T23:59:59Z 1000 FIXED_AMOUNT EUR on LICENSE_BASE",
	}, got)
}

// knownEntitlements is the dataset's entitlements as a flag's create sees them.
func knownEntitlements() []featureflag.KnownEntitlement {
	known := make([]featureflag.KnownEntitlement, 0, len(entitlements))
	for _, ent := range entitlements {
		typ := featureflag.EntitlementConfig
		switch {
		case entitlementschema.IsNumberFamily(ent.Type):
			typ = featureflag.EntitlementNumber
		case ent.Type == entitlementschema.Boolean:
			typ = featureflag.EntitlementBoolean
		}
		known = append(known, featureflag.KnownEntitlement{Slug: ent.Slug, Type: typ})
	}
	return known
}

// targetingCatalogue is what a targeting rule may name in this dataset: its
// entitlements, license families, license versions and deployment zones.
func targetingCatalogue() featureflag.TargetingCatalogue {
	catalogue := featureflag.TargetingCatalogue{Entitlements: knownEntitlements()}
	for _, lic := range licenses {
		catalogue.Plans = append(catalogue.Plans, featureflag.TargetingKnownValue{Value: lic.Slug})
		for vi := range lic.Versions {
			catalogue.Licenses = append(catalogue.Licenses, featureflag.TargetingKnownValue{Value: versionSlug(lic, vi)})
		}
	}
	for _, zone := range deploymentZones {
		catalogue.DeploymentZones = append(catalogue.DeploymentZones, featureflag.TargetingKnownValue{Value: zone.Key})
	}
	return catalogue
}

// TestFlagsPassTheCreateValidation runs every seeded flag through the
// validation create-feature-flag applies: variants, default, metadata and
// each targeting rule against the dataset's catalogue.
func TestFlagsPassTheCreateValidation(t *testing.T) {
	known := targetingCatalogue()
	for _, flag := range featureFlags(datasetReferenceDate) {
		require.NoErrorf(t, flagvalidator.NewValidator().ValidateFlagInOrganization(&flag, known), "flag %q", flag.Slug)
	}
}

// TestInstanceMetadataFollowsTheDeclaredFields holds every instance's metadata
// to the INSTANCE fields the seed declares, strictly, as the metadata
// validator composes them. The seed writes the fields' schemas straight to the
// table, so their shape is checked here as a metadata-field write would.
func TestInstanceMetadataFollowsTheDeclaredFields(t *testing.T) {
	fields := make([]metadatafieldsdb.MetadataField, 0, len(metadataFieldsInstance))
	for _, f := range metadataFieldsInstance {
		encoded, err := json.Marshal(f.JSONSchema)
		require.NoError(t, err)
		require.NoErrorf(t, metadatavalidator.ValidateSchemaShape(encoded), "field %q", f.Key)
		fields = append(fields, metadatafieldsdb.MetadataField{Key: f.Key, JsonSchema: encoded})
	}
	composed, err := metadatavalidator.BuildResourceSchema(fields, true)
	require.NoError(t, err)

	for _, cust := range customers {
		for _, inst := range cust.Instances {
			require.NoErrorf(t, metadatavalidator.ValidateMetadata(jsonRoundTrip(t, inst.MetadataPayload()), composed), "instance %q", inst.Slug)
		}
	}
}

// TestBetaListsAreDeclaredAsWritten pins the three beta lists: their keys,
// labels and schema, an array of distinct slugs of the one beta.
func TestBetaListsAreDeclaredAsWritten(t *testing.T) {
	var want map[string]any
	require.NoError(t, json.Unmarshal([]byte(`{"type":"array","items":{"type":"string","enum":["order-forecast"]},"uniqueItems":true}`), &want))

	got := map[string]string{}
	for _, f := range metadataFieldsInstance {
		if !strings.HasPrefix(f.Key, "beta") {
			continue
		}
		require.Equal(t, metadatafieldsdb.MetadataFieldResourceTypeINSTANCE, f.ResourceType, f.Key)
		require.Equal(t, want, jsonRoundTrip(t, f.JSONSchema), f.Key)
		got[f.Key] = f.Label
	}
	require.Equal(t, map[string]string{
		"betaAccess": "Beta access",
		"betaOptIn":  "Beta opt-in",
		"betaOptOut": "Beta opt-out",
	}, got)
}

// TestOrderForecastReadsEachInstancesBetaLists evaluates the beta's rules in
// order, the first match deciding, against each instance's seeded metadata:
// four instances in four states -- invited, opted in, invited then opted out,
// untouched -- and an evaluation that names no instance, which reads the
// default without any rule failing.
func TestOrderForecastReadsEachInstancesBetaLists(t *testing.T) {
	flags := featureFlags(datasetReferenceDate)
	i := slices.IndexFunc(flags, func(flag schema.FeatureFlag) bool { return flag.Slug == "order-forecast" })
	require.GreaterOrEqual(t, i, 0)
	flag := flags[i]

	require.Equal(t, "Order Forecast", flag.Name)
	require.Equal(t, "boolean", flag.Type)
	require.True(t, flag.Enabled)
	require.Equal(t, map[string]any{
		"stage":       "public_beta",
		"title":       "Order forecast",
		"description": "See tomorrow's expected orders, worked out from your restaurant's last weeks.",
	}, flag.Metadata, "a listed beta shows customers a title and a description")
	require.Equal(t, []string{"off"}, flag.DefaultVariant.GetVariantValue().GetVariants())

	var names []string
	for _, targeting := range flag.Targetings {
		names = append(names, targeting.(*schema.BasicTargeting).Name)
	}
	require.Equal(t, []string{"Opted out", "Invited", "Opted in"}, names)

	// evaluate answers the variant served and the rule that served it, "" for
	// the default.
	evaluate := func(kaiten map[string]any) (string, string) {
		engine, err := featureflag.NewEngine(openfeature.EvaluationContext{
			TargetingKey: "sakura-tokyo",
			Inputs:       map[string]any{featureflag.FactsRoot: kaiten},
		})
		require.NoError(t, err)
		for _, targeting := range flag.Targetings {
			basic := targeting.(*schema.BasicTargeting)
			matched, err := engine.EvaluateRule(t.Context(), basic.Rule.Value)
			require.NoErrorf(t, err, "rule %q", basic.Name)
			if matched {
				return string(basic.Variant), basic.Name
			}
		}
		return "off", ""
	}

	got := map[string][2]string{}
	enrolled := 0
	for _, cust := range customers {
		for _, inst := range cust.Instances {
			metadata := jsonRoundTrip(t, inst.MetadataPayload())
			if len(inst.Metadata) > 0 {
				enrolled++
			}
			variant, rule := evaluate(map[string]any{"instance": map[string]any{"slug": inst.Slug, "metadata": metadata}})
			got[inst.Slug] = [2]string{variant, rule}
		}
	}
	require.Equal(t, 3, enrolled, "only the three enrolled instances carry beta lists")
	require.Equal(t, map[string][2]string{
		"sakura-tokyo-prod":    {"on", "Invited"},
		"sakura-tokyo-demo":    {"off", ""},
		"ninja-osaka-prod":     {"on", "Opted in"},
		"ninja-osaka-delivery": {"off", ""},
		"demo-restaurant-prod": {"off", "Opted out"},
		"kappa-kyoto-prod":     {"off", ""},
	}, got)

	variant, rule := evaluate(map[string]any{"customer": map[string]any{"slug": "sakura-tokyo"}})
	require.Equal(t, [2]string{"off", ""}, [2]string{variant, rule}, "an evaluation naming no instance")
}

// jsonRoundTrip is v as it reads back from a jsonb column.
func jsonRoundTrip[T any](t *testing.T, v T) map[string]any {
	t.Helper()
	encoded, err := json.Marshal(v)
	require.NoError(t, err)
	var decoded map[string]any
	require.NoError(t, json.Unmarshal(encoded, &decoded))
	return decoded
}
