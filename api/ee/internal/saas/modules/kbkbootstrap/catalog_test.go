package kbkbootstrap

import (
	"slices"
	"testing"

	"github.com/kaitencloud/kaiten/api/pkg/dogfooding"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCatalogDeclaresEveryEntitlementExactlyOnce(t *testing.T) {
	t.Parallel()

	seen := make(map[string]bool, len(Catalog()))
	for _, entitlement := range Catalog() {
		assert.NotEmpty(t, entitlement.Name, "entitlement %q has no name", entitlement.Slug)
		assert.NotEmpty(t, entitlement.Slug, "entitlement %q has no slug", entitlement.Name)
		// Description is required by CreateEntitlementBody, so an empty one is a
		// 422 at bootstrap time rather than a cosmetic omission.
		assert.NotEmpty(t, entitlement.Description, "entitlement %q has no description", entitlement.Slug)
		assert.False(t, seen[entitlement.Slug], "entitlement %q is declared twice", entitlement.Slug)
		seen[entitlement.Slug] = true
	}

	assert.Len(t, Catalog(), len(dogfooding.EntitlementSlugs))
}

// The assertion the whole aliasing exists for, and the one the const block
// cannot make on its own: aliases guarantee every slug here IS Core's, not that
// every slug of Core's is here. A slug Core added and this catalog skipped
// compiles fine and fails in production -- Core reports usage against an
// entitlement that was never created, so the next create on that path cannot
// verify its limit and answers 503.
//
// Exact, both directions. An extra entitlement here is a quota nobody consumes,
// which is only cosmetic until someone sets a threshold on it.
func TestCatalogCoversExactlyCoresSlugs(t *testing.T) {
	t.Parallel()

	created := make([]string, 0, len(Catalog()))
	for _, entitlement := range Catalog() {
		created = append(created, entitlement.Slug)
	}

	assert.ElementsMatch(t, dogfooding.EntitlementSlugs, created)
}

// A gated slug is one a create is refused on, so one missing from the catalog is a
// create path gated on an entitlement that does not exist.
func TestEveryGatedSlugIsCreated(t *testing.T) {
	t.Parallel()

	created := make(map[string]bool, len(Catalog()))
	for _, entitlement := range Catalog() {
		created[entitlement.Slug] = true
	}

	for _, slug := range dogfooding.GatedEntitlementSlugs {
		assert.True(t, created[slug], "a create is gated on %q, which this catalog never creates", slug)
	}
}

func TestEveryEntitlementBelongsToADeclaredGroup(t *testing.T) {
	t.Parallel()

	declared := make(map[string]bool, len(Groups()))
	for _, group := range Groups() {
		declared[group.Slug] = true
	}

	for _, entitlement := range Catalog() {
		// A group is created before the entitlements naming it, and an
		// entitlement naming a group that does not exist fails the create.
		assert.True(t, declared[entitlement.GroupSlug], "entitlement %q names undeclared group %q", entitlement.Slug, entitlement.GroupSlug)
	}
}

// An entry has one of four shapes, one per group, and this is the test that there is
// no fifth: a quota is visible and labelled, a catalog object is hidden and labelled,
// a contract term (a CONFIG term or a BOOLEAN capability) is visible and unlabelled,
// a usage counter is hidden and labelled.
func TestEachGroupHoldsOneShapeOfEntry(t *testing.T) {
	t.Parallel()

	for _, entitlement := range Catalog() {
		visible := entitlement.GroupSlug == GroupQuotasSlug || entitlement.GroupSlug == GroupContractSlug
		assert.Equal(t, visible, entitlement.IsUserFacing, "%q in %q", entitlement.Slug, entitlement.GroupSlug)
		assert.Equal(t, entitlement.GroupSlug == GroupContractSlug, entitlement.IsConfig || entitlement.IsBoolean, "%q in %q", entitlement.Slug, entitlement.GroupSlug)
		assert.False(t, entitlement.IsConfig && entitlement.IsBoolean, "%q is both CONFIG and BOOLEAN", entitlement.Slug)

		if entitlement.IsUserFacing {
			assert.NotEmpty(t, entitlement.Icon, "visible %q has no icon", entitlement.Slug)
			assert.NotZero(t, entitlement.DisplayOrder, "visible %q has no display order", entitlement.Slug)
		} else {
			// A hidden counter with an icon or a display order would render on a
			// pricing page, which is exactly what keeping it hidden is for.
			assert.Empty(t, entitlement.Icon, "hidden %q carries an icon", entitlement.Slug)
			assert.Zero(t, entitlement.DisplayOrder, "hidden %q carries a display order", entitlement.Slug)
		}

		if entitlement.IsConfig || entitlement.IsBoolean {
			// Core: "unit fields are only allowed when type is NUMBER or
			// NUMBER_AI_CREDIT", and nothing aggregates a term of the contract.
			assert.Empty(t, entitlement.UnitSingular, "contract term %q carries a unit", entitlement.Slug)
			assert.Empty(t, entitlement.Aggregation, "contract term %q aggregates", entitlement.Slug)
			assert.False(t, entitlement.Monthly, "contract term %q resets", entitlement.Slug)

			continue
		}

		// Core validates the unit labels as an all-or-none pair.
		assert.NotEmpty(t, entitlement.UnitSingular, "%q has no singular unit", entitlement.Slug)
		assert.NotEmpty(t, entitlement.UnitPlural, "%q has no plural unit", entitlement.Slug)
	}
}

// Core's COUNT adds one per report whatever its value, so a counter decremented on
// deletion has to be a SUM: as a COUNT, every deletion would count as a creation.
// The stock counters -- every one Core gates a create on -- are therefore SUM, and
// COUNT is kept for the counters nothing decrements.
func TestEveryDecrementedCounterIsASum(t *testing.T) {
	t.Parallel()

	for _, entitlement := range Catalog() {
		if slices.Contains(dogfooding.GatedEntitlementSlugs, entitlement.Slug) {
			assert.Equal(t, sumAggregation, entitlement.Aggregation, "%q is decremented on deletion", entitlement.Slug)
		}
		if entitlement.GroupSlug == GroupPlatformUsageSlug {
			assert.Equal(t, countAggregation, entitlement.Aggregation, "%q only ever counts events", entitlement.Slug)
		}
	}
}

// This catalog decides which entries are created as CONFIG and Core decides which
// slugs are: get it backwards and the create is rejected, or the licence carries a
// value of a shape nothing reading it expects.
func TestContractTermsAreExactlyCoresConfigSlugs(t *testing.T) {
	t.Parallel()

	declared := []string{}
	for _, entitlement := range Catalog() {
		if entitlement.IsConfig {
			declared = append(declared, entitlement.Slug)
		}
	}

	assert.ElementsMatch(t, dogfooding.ConfigEntitlementSlugs, declared)
}

// Core reads a capability off the grant's BOOLEAN value: declared as anything else,
// the read fails and the feature it gates answers 503.
func TestCapabilitiesAreExactlyCoresBooleanSlugs(t *testing.T) {
	t.Parallel()

	declared := []string{}
	for _, entitlement := range Catalog() {
		if entitlement.IsBoolean {
			declared = append(declared, entitlement.Slug)
		}
	}

	assert.ElementsMatch(t, dogfooding.BooleanEntitlementSlugs, declared)
}

func TestVouchersAndAddonsAreVisibleBooleanCapabilities(t *testing.T) {
	t.Parallel()

	for _, slug := range []string{dogfooding.VouchersEntitlementSlug, dogfooding.AddonsEntitlementSlug} {
		index := slices.IndexFunc(Catalog(), func(entitlement Entitlement) bool { return entitlement.Slug == slug })
		require.NotEqual(t, -1, index, "capability %q is missing", slug)
		entitlement := Catalog()[index]
		assert.True(t, entitlement.IsBoolean, slug)
		assert.False(t, entitlement.IsConfig, slug)
		assert.Equal(t, GroupContractSlug, entitlement.GroupSlug, slug)
		assert.True(t, entitlement.IsUserFacing, slug)
		assert.Empty(t, entitlement.Aggregation, slug)
		assert.Empty(t, entitlement.UnitSingular, slug)
		assert.Empty(t, entitlement.UnitPlural, slug)
		assert.False(t, entitlement.Monthly, slug)
		assert.Equal(t, booleanEntitlementType, deref(entitlementInput(entitlement).Type), slug)
	}
}

// The monthly counters are the three Core already reports, the webhook events
// saas-api publishes and the metering events, the two quotas sold per month: the
// window is immutable once created, so getting one wrong is a recreate.
func TestOnlyThePlatformUsageCountersAndTheSoldEventsResetMonthly(t *testing.T) {
	t.Parallel()

	monthly := []string{}
	for _, entitlement := range Catalog() {
		if entitlement.Monthly {
			monthly = append(monthly, entitlement.Slug)
		}
	}

	assert.ElementsMatch(t, []string{
		FeatureFlagEvaluatedSlug, EntitlementValuesCheckedSlug, EntitlementValuesReportedSlug,
		WebhookSlug, MeteringEventSlug,
	}, monthly)
}

func TestGroupsAreDeclaredOnceEach(t *testing.T) {
	t.Parallel()

	seen := map[string]bool{}
	for _, group := range Groups() {
		assert.NotEmpty(t, group.Name, "group %q has no name", group.Slug)
		assert.NotEmpty(t, group.Description, "group %q has no description", group.Slug)
		assert.False(t, seen[group.Slug], "group %q is declared twice", group.Slug)
		seen[group.Slug] = true
	}

	assert.ElementsMatch(t, []string{GroupQuotasSlug, GroupCatalogObjectsSlug, GroupContractSlug, GroupPlatformUsageSlug}, keysOf(seen))
}

// The accessors hand out copies, so a caller ranging over Catalog() and mutating
// the result cannot change the catalog the bootstrap command converges on.
func TestAccessorsHandOutCopies(t *testing.T) {
	t.Parallel()

	require.NotEmpty(t, Catalog())
	Catalog()[0].Slug = "mutated"
	Groups()[0].Slug = "mutated"

	assert.NotEqual(t, "mutated", Catalog()[0].Slug)
	assert.NotEqual(t, "mutated", Groups()[0].Slug)
}

func keysOf(set map[string]bool) []string {
	keys := make([]string, 0, len(set))
	for key := range set {
		keys = append(keys, key)
	}

	return keys
}
