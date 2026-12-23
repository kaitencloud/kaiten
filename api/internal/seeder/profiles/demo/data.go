package demo

import (
	"fmt"
	"maps"
	"math"
	"slices"
	"time"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/modules/addons/assignaddonentitlement"
	addoncatalogue "github.com/kaitencloud/kaiten/api/internal/modules/addons/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/modules/addons/createaddon"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/exceptions"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/period"
	entitlementschema "github.com/kaitencloud/kaiten/api/internal/modules/entitlements/schema"
	entitlementvalue "github.com/kaitencloud/kaiten/api/internal/modules/entitlements/value"
	"github.com/kaitencloud/kaiten/api/internal/modules/featureflags/schema"
	instanceschema "github.com/kaitencloud/kaiten/api/internal/modules/instances/schema"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/prices"
	licenseschema "github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	metadatafieldsdb "github.com/kaitencloud/kaiten/api/internal/modules/metadatafields/infrastructure/db"
	vouchercatalogue "github.com/kaitencloud/kaiten/api/internal/modules/vouchers/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/seeder/seedkit"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
)

// datasetReferenceDate is "today" from the Kaiten Sushi Shop dataset's own
// point of view (its _meta.date). Every backdated timestamp below (instance
// creation, the deployment journal) is expressed as an
// absolute time under this reference and re-anchored onto the seeder's
// actual run time by relativeToNow, so the dataset's internal chronology
// (ordering, day-scale gaps) survives no matter when `demo` is seeded.
var datasetReferenceDate = time.Date(2026, 9, 8, 0, 0, 0, 0, time.UTC)

func relativeToNow(t time.Time, now time.Time) time.Time {
	return now.Add(t.Sub(datasetReferenceDate))
}

// relativeDay is relativeToNow for a date that names a day rather than a
// moment: the same distance, from the start of the seed's own UTC day. The
// dated rollouts and the campaign's end are such dates.
func relativeDay(t time.Time, now time.Time) time.Time {
	return relativeToNow(t, now.UTC().Truncate(24*time.Hour))
}

var metadataFieldsDeploymentZone = []seedkit.MetadataFieldDef{
	{
		Key:          "compliance_profile",
		Label:        "Compliance profile",
		ResourceType: metadatafieldsdb.MetadataFieldResourceTypeDEPLOYMENTZONE,
		DisplayOrder: 1,
		JSONSchema: map[string]any{
			"type": "string",
			"enum": []string{"standard", "pci-dss"},
		},
	},
	{
		Key:          "region",
		Label:        "Cloud region",
		ResourceType: metadatafieldsdb.MetadataFieldResourceTypeDEPLOYMENTZONE,
		DisplayOrder: 2,
		JSONSchema: map[string]any{
			"type": "string",
		},
	},
	{
		Key:          "dedicated",
		Label:        "Dedicated",
		ResourceType: metadatafieldsdb.MetadataFieldResourceTypeDEPLOYMENTZONE,
		DisplayOrder: 3,
		JSONSchema: map[string]any{
			"type": "boolean",
		},
	},
}

var metadataFieldsInstance = []seedkit.MetadataFieldDef{
	{
		Key:          "environment",
		Label:        "Environment",
		ResourceType: metadatafieldsdb.MetadataFieldResourceTypeINSTANCE,
		DisplayOrder: 1,
		JSONSchema: map[string]any{
			"type": "string",
			"enum": []string{"production", "staging", "demo"},
		},
	},
	// The three lists a beta's flag reads, each one a set of flag slugs: the
	// betas the vendor invited the instance to, and the ones its customer
	// turned on or off. order-forecast is the dataset's only beta, so it is
	// the only slug the lists accept.
	{
		Key:          "betaAccess",
		Label:        "Beta access",
		ResourceType: metadatafieldsdb.MetadataFieldResourceTypeINSTANCE,
		DisplayOrder: 2,
		JSONSchema:   betaListSchema(),
	},
	{
		Key:          "betaOptIn",
		Label:        "Beta opt-in",
		ResourceType: metadatafieldsdb.MetadataFieldResourceTypeINSTANCE,
		DisplayOrder: 3,
		JSONSchema:   betaListSchema(),
	},
	{
		Key:          "betaOptOut",
		Label:        "Beta opt-out",
		ResourceType: metadatafieldsdb.MetadataFieldResourceTypeINSTANCE,
		DisplayOrder: 4,
		JSONSchema:   betaListSchema(),
	},
}

// betaListSchema is the schema of the three beta lists: distinct slugs of the
// dataset's betas. A fresh map each call, so no two fields share one.
func betaListSchema() map[string]any {
	return map[string]any{
		"type": "array",
		"items": map[string]any{
			"type": "string",
			"enum": []string{betaFlagSlug},
		},
		"uniqueItems": true,
	}
}

// ── Organization identity ────────────────────────────────────────────────────
//
// Exported: cmd/seeder's tokens command needs these to mint dev switcher
// tokens for this org without duplicating them (see TokenTargets below), and
// the dev profile needs them to ensure this same org as its own org shell
// (see EnsureOrganizationAndUsers).
//
// Members are seedkit.DevData's five TMNT identities, not a bespoke set --
// the source dataset has no `users` section of its own (only the machine
// `sdk` service account below), and reusing the shared dev identities is
// what makes this org reachable through the same local dev token switcher
// every other local org uses.
const (
	OrganizationExternalID = "seed-kaiten-sushi-shop"
	OrganizationName       = "Kaiten Sushi Shop"
)

var OrganizationID = uuid.MustParse("55555555-5555-5555-5555-555555555555")

// ── Zone keys ──────────────────────────────────────────────────────────────
// These double as the deployment zones' slugs (passed explicitly at create
// time) so the source dataset's own zone slugs survive verbatim.

const (
	zoneKeySharedAPAC      = "shared-apac"
	zoneKeySharedEU        = "shared-eu"
	zoneKeySakuraDedicated = "sakura-dedicated"
)

// ── Entitlements ───────────────────────────────────────────────────────────

// entitlementDef is one catalogue entitlement.
//
// ResetPeriod and ResetAnchor make a NUMBER entitlement periodic: its usage is
// counted in a window that restarts on that cadence instead of over the life
// of the instance. Both nil is a lifetime counter. They go to create-entitlement
// as written, and seedUsageMetrics reads them to scale each periodic counter to
// the part of its window that has elapsed (windowShare), so which entitlements
// reset is said once, here. The anchor is spelled out even where it is the
// default the API would fill in, because the seed computes the window from it.
//
// WarningThresholdPercent is the share of the grant from which usage is worth
// a look before anything is refused: the mark on a usage meter, and what puts
// an instance in "Watch". Nil is no warning.
//
// The presentation fields are what customer-facing components render: a
// pricing table or a usage meter shows the user-facing entitlements, in
// DisplayOrder, with their icon and unit labels, and hides the rest. Unit
// labels go on NUMBER entitlements only, both or neither.
//
// The sale unit is what a metered price bills per: its labels, and the factor
// of units in one sale unit. All three or none, on top of the unit labels.
//
// UsageSource and Sources make a NUMBER entitlement combined (COMBINED_USAGE):
// its usage is the weighted sum of its sources' usage, computed when it is
// read, so it is granted by no License and reported on by no instance. Its
// sources must be summable and share one window, which it takes; the seed
// spells that window out, and the API accepts it only when it is theirs.
//
// LimitScope RESOURCE makes a NUMBER entitlement count per resource: one
// counter per resource of the instance, each against the same limit, seeded
// from an instance's ResourceUsageValues. Nil is the default, INSTANCE.
type entitlementDef struct {
	Name              string
	Slug              string
	Description       string
	GroupSlugs        []string
	Type              entitlementschema.Type
	AggregationMethod *entitlementschema.AggregationMethod
	UsageSource       *entitlementschema.UsageSource
	Sources           []entitlementschema.EntitlementSource
	LimitScope        *entitlementschema.LimitScope
	ResetPeriod       *period.ResetPeriod
	ResetAnchor       *period.ResetAnchor
	Icon              string
	UnitSingular      *string
	UnitPlural        *string
	SaleUnitSingular  *string
	SaleUnitPlural    *string
	SaleUnitFactor    *float64
	// WarningThresholdPercent goes on NUMBER entitlements only, and never on a
	// combined one, which the API refuses.
	WarningThresholdPercent *int32
	UserFacing              bool
	DisplayOrder            int32
}

// warnAt80 warns at 80 % of the grant. Locations take none: Starter grants one,
// so its every customer would be told that its only restaurant is its last.
func warnAt80() *int32 { return ptr.To(int32(80)) }

var entitlementGroups = []seedkit.EntitlementGroupDef{
	{Name: "Delivery", Slug: "delivery"},
	{Name: "Restaurant Operations", Slug: "restaurant-operations"},
}

var entitlements = []entitlementDef{
	{
		Name:                    "Menu Items",
		Slug:                    "menu-items",
		Description:             "Number of dishes a restaurant can publish on its menu.",
		GroupSlugs:              []string{"restaurant-operations"},
		Type:                    entitlementschema.Number,
		AggregationMethod:       ptr.To(entitlementschema.Latest),
		Icon:                    "lucide:utensils",
		UnitSingular:            ptr.To("menu item"),
		UnitPlural:              ptr.To("menu items"),
		WarningThresholdPercent: warnAt80(),
		UserFacing:              true,
		DisplayOrder:            1,
	},
	{
		Name:              "Monthly Orders",
		Slug:              "monthly-orders",
		Description:       "Orders a restaurant can process per month.",
		GroupSlugs:        []string{"restaurant-operations"},
		Type:              entitlementschema.Number,
		AggregationMethod: ptr.To(entitlementschema.Sum),
		// Periodic: orders count per calendar month, as its name says, and
		// so do reservations and the activity that sums both. Menu items,
		// delivery drivers, locations and tables are lifetime counters.
		ResetPeriod:  ptr.To(period.Month),
		ResetAnchor:  ptr.To(period.Calendar),
		Icon:         "lucide:shopping-cart",
		UnitSingular: ptr.To("order"),
		UnitPlural:   ptr.To("orders"),
		// Sold per order: what its overage prices bill per.
		SaleUnitSingular:        ptr.To("order"),
		SaleUnitPlural:          ptr.To("orders"),
		SaleUnitFactor:          ptr.To(1.0),
		WarningThresholdPercent: warnAt80(),
		UserFacing:              true,
		DisplayOrder:            2,
	},
	{
		Name:                    "Delivery Drivers",
		Slug:                    "delivery-drivers",
		Description:             "Delivery driver accounts a restaurant can register.",
		GroupSlugs:              []string{"delivery"},
		Type:                    entitlementschema.Number,
		AggregationMethod:       ptr.To(entitlementschema.Latest),
		Icon:                    "lucide:bike",
		UnitSingular:            ptr.To("driver"),
		UnitPlural:              ptr.To("drivers"),
		WarningThresholdPercent: warnAt80(),
		UserFacing:              true,
		DisplayOrder:            3,
	},
	{
		Name:              "Locations",
		Slug:              "locations",
		Description:       "Physical restaurant locations under one account.",
		GroupSlugs:        []string{"restaurant-operations"},
		Type:              entitlementschema.Number,
		AggregationMethod: ptr.To(entitlementschema.Latest),
		Icon:              "lucide:map-pin",
		UnitSingular:      ptr.To("location"),
		UnitPlural:        ptr.To("locations"),
		UserFacing:        true,
		DisplayOrder:      4,
	},
	{
		Name:         "Delivery Tracking",
		Slug:         "delivery-tracking",
		Description:  "Real-time delivery tracking for end customers.",
		GroupSlugs:   []string{"delivery"},
		Type:         entitlementschema.Boolean,
		Icon:         "lucide:navigation",
		UserFacing:   true,
		DisplayOrder: 5,
	},
	{
		Name:        "Support Tier",
		Slug:        "support-tier",
		Description: "Support channel and response commitment for the restaurant.",
		// The source dataset's entitlement_groups only cover the other five
		// entitlements. Grouped here anyway so every entitlement belongs to
		// at least one group, per data_test.go's coverage check.
		GroupSlugs:   []string{"restaurant-operations"},
		Type:         entitlementschema.Config,
		Icon:         "lucide:life-buoy",
		UserFacing:   true,
		DisplayOrder: 6,
	},
	// The three below show a combined entitlement and a per-resource one. A
	// combined entitlement sums counters aggregated by SUM or COUNT on one
	// window, and monthly-orders was the only such counter, so Monthly
	// Reservations is the second source Monthly Activity sums. They come after
	// the first six in display order, which keeps those six where they are.
	{
		Name:              "Monthly Reservations",
		Slug:              "monthly-reservations",
		Description:       "Table reservations a restaurant can take per month.",
		GroupSlugs:        []string{"restaurant-operations"},
		Type:              entitlementschema.Number,
		AggregationMethod: ptr.To(entitlementschema.Sum),
		// On monthly-orders' window, so that the two can be summed.
		ResetPeriod:             ptr.To(period.Month),
		ResetAnchor:             ptr.To(period.Calendar),
		Icon:                    "lucide:calendar-check",
		UnitSingular:            ptr.To("reservation"),
		UnitPlural:              ptr.To("reservations"),
		WarningThresholdPercent: warnAt80(),
		UserFacing:              true,
		DisplayOrder:            7,
	},
	{
		// Shown, not enforced: no License grants it and nothing is reported
		// on it. The console and the customer portal show a combined
		// entitlement's total only where it is user facing, and the pricing
		// table lists it with the weighted sum of what each plan grants of
		// its sources, so it is user facing like the rest.
		Name:              "Monthly Activity",
		Slug:              "monthly-activity",
		Description:       "Orders and reservations as one figure: a reservation counts for half an order. Shown, not enforced.",
		GroupSlugs:        []string{"restaurant-operations"},
		Type:              entitlementschema.Number,
		AggregationMethod: ptr.To(entitlementschema.Sum),
		UsageSource:       ptr.To(entitlementschema.CombinedUsage),
		Sources: []entitlementschema.EntitlementSource{
			{EntitlementSlug: "monthly-orders", Weight: "1"},
			{EntitlementSlug: "monthly-reservations", Weight: "0.5"},
		},
		// Its sources' window, which it would take anyway.
		ResetPeriod:  ptr.To(period.Month),
		ResetAnchor:  ptr.To(period.Calendar),
		Icon:         "lucide:activity",
		UnitSingular: ptr.To("order"),
		UnitPlural:   ptr.To("orders"),
		UserFacing:   true,
		DisplayOrder: 8,
	},
	{
		// One counter per location of the instance, each against the same
		// limit: a lifetime count of things, aggregated by LATEST like the
		// dataset's other counts.
		Name:                    "Tables per Location",
		Slug:                    "tables-per-location",
		Description:             "Tables each restaurant location can seat and manage.",
		GroupSlugs:              []string{"restaurant-operations"},
		Type:                    entitlementschema.Number,
		AggregationMethod:       ptr.To(entitlementschema.Latest),
		LimitScope:              ptr.To(entitlementschema.LimitScopeResource),
		Icon:                    "lucide:armchair",
		UnitSingular:            ptr.To("table"),
		UnitPlural:              ptr.To("tables"),
		WarningThresholdPercent: warnAt80(),
		UserFacing:              true,
		DisplayOrder:            9,
	},
}

// entitlementBySlug is the definition of the entitlement slugged slug, the key
// usage values and grants name it by.
func entitlementBySlug(slug string) (entitlementDef, bool) {
	for _, ent := range entitlements {
		if ent.Slug == slug {
			return ent, true
		}
	}
	return entitlementDef{}, false
}

// ── Licenses ───────────────────────────────────────────────────────────────

// licenseVersionDef is one version of a license family: the description it
// carries, whether it may be served, whether it is the version the family
// puts forward, and what it grants differently from the rest of its family.
//
// LifecycleState is the state the version ends the seed in. An Archived version
// is not created that way -- create-license refuses it -- but created Published
// and then archived, see seedkit.LicenseCreationState.
//
// IsDefault sits here rather than on the family because that is where the
// column is: at most one version of a family may hold it, and only a Published
// one may (license_default_must_be_published_check). data_test.go checks both
// without needing a database.
//
// Grants overrides the family's grants (licenseEntitlementValues) for this
// version only. A revision is a change in what a product grants, not only in
// how it is described, so every family with several versions has at least one
// that differs (data_test.go). Keys must be entitlements the family grants.
//
// Withholds names entitlements the family grants that this version does not.
// Only a draft withholds one: nothing runs on a draft, and an empty cell is
// what a cell to decide needs, since a grant decides its cell (data_test.go).
//
// Prices are what the version sells for, created in this order. An archived
// version takes no new price, so a priced version that ends archived must be
// one an instance holds back until seedLicensePricing has run (withdrawnLater).
//
// Notes are the License matrix's working notes on the version's cells, written
// once its grants exist (seedLicenseNotes): a text explaining a packaging
// choice, or, on a draft only, a cell marked to decide beside no grant. The
// API keeps those rules, and data_test.go checks them without a database.
type licenseVersionDef struct {
	Description    string
	LifecycleState licenseschema.LifecycleState
	IsDefault      bool
	Grants         map[string]entitlementGrant
	Withholds      []string
	Prices         []prices.Draft
	Notes          []licenseschema.LicenseEntitlementNoteEntry
}

// licenseDef is one product. Slug is its family's slug, which is also its
// first version's: later versions get {Slug}-v{n}. It is fixed rather than
// generated so the catalogue has the same addresses on every seed -- the family
// slug is the stable handle a pricing page or a doc points at.
//
// The rest is how billing sells the family. PricingType goes on every version,
// with SelfServeCtaURL, where a CUSTOM family's call to action leads. Public
// lists the family in the public catalogue, and Fallback names the FREE family
// its instances move to when their subscription ends.
type licenseDef struct {
	Name            string
	Slug            string
	Type            licenseschema.Type
	PricingType     licenseschema.PricingType
	SelfServeCtaURL *string
	Public          bool
	Fallback        *string
	Versions        []licenseVersionDef // oldest first
}

// The three families exist to show the three shapes a catalogue actually has,
// because a demo where every product has exactly one published version shows
// none of what license families are for.
//
// They are sold the three ways a catalogue sells: Starter is the free plan and
// the fallback of the two others, Standard is sold online, Premium on request.
// Amounts are in euro cents.
//
// The License matrix (the Licenses page's Matrix tab) shows their notes beside
// the grants: four that explain a packaging choice, three of them on published
// versions, and one cell to decide, Premium v3's delivery drivers.
var licenses = []licenseDef{
	{
		// The simple case: one version, which is its family's default.
		Name:        "Starter",
		Slug:        "starter",
		Type:        licenseschema.Community,
		PricingType: licenseschema.PricingTypeFree,
		Public:      true,
		Versions: []licenseVersionDef{
			{
				Description:    "Entry tier for single-location restaurants getting started.",
				LifecycleState: licenseschema.Published,
				IsDefault:      true,
				Prices:         []prices.Draft{flatFee("Starter", 1, "MONTHLY", "0")},
				Notes: []licenseschema.LicenseEntitlementNoteEntry{{
					EntitlementSlug: "locations",
					Note:            "One location only: Starter is for a single restaurant. A second location is what Standard sells, with up to three.",
				}},
			},
		},
	},
	{
		// A product revised once whose vendor still puts the first version
		// forward. v2 adds courier tracking and is on sale, but the family
		// resolves to v1 until its default moves: a default outranks a newer
		// published version, which is the rule this family is here to show.
		Name:        "Standard",
		Slug:        "standard",
		Type:        licenseschema.Development,
		PricingType: licenseschema.PricingTypePaid,
		Public:      true,
		Fallback:    ptr.To("starter"),
		Versions: []licenseVersionDef{
			{
				Description:    "Growing restaurants with delivery operations.",
				LifecycleState: licenseschema.Published,
				IsDefault:      true,
				Grants: map[string]entitlementGrant{
					"delivery-tracking": {Value: map[string]any{"type": "boolean", "value": false}},
				},
				Prices: standardPrices(),
				Notes: []licenseschema.LicenseEntitlementNoteEntry{{
					EntitlementSlug: "delivery-tracking",
					Note:            "Off in v1: courier tracking came with release 2026.8.0. v2 grants it, and v1 stays the family's default for now.",
				}},
			},
			{
				Description:    "Growing restaurants with delivery operations, now including courier tracking.",
				LifecycleState: licenseschema.Published,
				Prices:         standardPrices(),
			},
		},
	},
	{
		// The lifecycle case, and the one the family endpoints were built for:
		// an old version withdrawn from sale, the version customers actually
		// buy, and a newer one still being prepared. Resolving this family has
		// to answer v2 -- not v3, which is the newest but a draft, and not v1,
		// which stays addressable by its own slug but is no longer on sale.
		Name:            "Premium",
		Slug:            "premium",
		Type:            licenseschema.Paid,
		PricingType:     licenseschema.PricingTypeCustom,
		SelfServeCtaURL: ptr.To("https://kaiten-sushi.example/contact-sales"),
		Public:          true,
		Fallback:        ptr.To("starter"),
		Versions: []licenseVersionDef{
			{
				Description:    "Multi-location restaurant groups with delivery fleets of up to five drivers.",
				LifecycleState: licenseschema.Archived,
				Grants: map[string]entitlementGrant{
					"delivery-drivers": {Value: map[string]any{"type": "number", "value": int32(5)}, LimitCapExceededOveragePercent: ptr.To(int32(20))},
				},
				Prices: []prices.Draft{
					flatFee("Premium, monthly", 1, "MONTHLY", "24000"),
					ordersAboveAllowance(2, "15"),
				},
			},
			{
				Description:    "Multi-location restaurant groups with larger delivery fleets and fleet analytics.",
				LifecycleState: licenseschema.Published,
				IsDefault:      true,
				Prices: []prices.Draft{
					flatFee("Premium, yearly", 1, "ANNUAL", "290000"),
					flatFee("Premium, monthly", 2, "MONTHLY", "29000"),
					ordersAboveAllowance(3, "15"),
				},
				Notes: []licenseschema.LicenseEntitlementNoteEntry{{
					EntitlementSlug: "delivery-drivers",
					Note:            "Ten drivers, up from five in v1: groups on v1 were reaching the five-driver cap. Larger fleets add Extra delivery drivers packs.",
				}},
			},
			{
				// Being prepared, so not priced yet, and not settled either: its
				// fleet size is still open, so it withholds the family's driver
				// grant and that cell is the dataset's one cell to decide.
				Description:    "Multi-location groups with fleet analytics, and AI menu forecasting for menus twice the size.",
				LifecycleState: licenseschema.Draft,
				Grants: map[string]entitlementGrant{
					"menu-items": {Value: map[string]any{"type": "number", "value": int32(100)}, LimitCapExceededOveragePercent: ptr.To(int32(20))},
				},
				Withholds: []string{"delivery-drivers"},
				Notes: []licenseschema.LicenseEntitlementNoteEntry{
					{
						EntitlementSlug: "menu-items",
						Note:            "Doubled from v2's 50, for groups with menus twice the size. Same 20 % allowance as the other Premium limits.",
					},
					{
						EntitlementSlug: "delivery-drivers",
						Note:            "To decide: keep v2's ten drivers, or raise the cap for v3. Fleets above ten buy Extra delivery drivers packs today, five drivers a pack.",
						ToDecide:        true,
					},
				},
			},
		},
	},
}

// flatFee is the default price of a billing period, in euro cents.
func flatFee(label string, displayOrder int32, period, cents string) prices.Draft {
	return prices.Draft{
		BillingModel:      prices.ModelFlatFee,
		BillingTiming:     prices.TimingAdvance,
		BillingPeriod:     ptr.To(period),
		Currency:          "EUR",
		UnitAmountDecimal: cents,
		DisplayLabel:      ptr.To(label),
		DisplayOrder:      displayOrder,
		IsDefault:         true,
	}
}

// ordersAboveAllowance bills each monthly order above what the version grants,
// in euro cents. It can only bill within the grant's overage allowance (10 % of
// Standard's 100 orders, 20 % of Premium's 1,000), the reason an OVERAGE price
// needs a grant with a positive one.
func ordersAboveAllowance(displayOrder int32, cents string) prices.Draft {
	return prices.Draft{
		BillingModel:           prices.ModelOverage,
		BillingTiming:          prices.TimingArrears,
		Currency:               "EUR",
		UnitAmountDecimal:      cents,
		MeteredEntitlementSlug: "monthly-orders",
		DisplayLabel:           ptr.To("Orders above the allowance"),
		DisplayOrder:           displayOrder,
	}
}

// standardPrices are what both versions of Standard sell for.
func standardPrices() []prices.Draft {
	return []prices.Draft{
		flatFee("Standard, monthly", 1, "MONTHLY", "4900"),
		flatFee("Standard, yearly", 2, "ANNUAL", "49000"),
		ordersAboveAllowance(3, "50"),
	}
}

// entitlementGrant is one license's value for one entitlement, plus the
// per-grant overage enforcement that value carries (the same entitlement is
// a hard cap on one license and a soft cap on another -- KTN's per-grant
// enforcement model). Nil for non-numeric entitlements, where overage has no
// meaning.
type entitlementGrant struct {
	Value                          map[string]any
	LimitCapExceededOveragePercent *int32
}

// licenseEntitlementValues maps license name → entitlement slug → grant: what
// every version of the family grants, unless the version's own Grants say
// otherwise (see versionGrants).
var licenseEntitlementValues = map[string]map[string]entitlementGrant{
	"Starter": {
		"menu-items":       {Value: map[string]any{"type": "number", "value": int32(5)}, LimitCapExceededOveragePercent: ptr.To(int32(0))},
		"monthly-orders":   {Value: map[string]any{"type": "number", "value": int32(20)}, LimitCapExceededOveragePercent: ptr.To(int32(0))},
		"delivery-drivers": {Value: map[string]any{"type": "number", "value": int32(2)}, LimitCapExceededOveragePercent: ptr.To(int32(0))},
		"locations":        {Value: map[string]any{"type": "number", "value": int32(1)}, LimitCapExceededOveragePercent: ptr.To(int32(0))},
		"delivery-tracking": {
			Value: map[string]any{"type": "boolean", "value": false},
		},
		"monthly-reservations": {Value: map[string]any{"type": "number", "value": int32(50)}, LimitCapExceededOveragePercent: ptr.To(int32(0))},
		"tables-per-location":  {Value: map[string]any{"type": "number", "value": int32(15)}, LimitCapExceededOveragePercent: ptr.To(int32(0))},
		"support-tier": {
			Value: map[string]any{"type": "object", "value": map[string]any{
				"tier": "community", "channels": []string{"community-forum"}, "response_sla_hours": nil,
			}},
		},
	},
	"Standard": {
		"menu-items":           {Value: map[string]any{"type": "number", "value": int32(10)}, LimitCapExceededOveragePercent: ptr.To(int32(10))},
		"monthly-orders":       {Value: map[string]any{"type": "number", "value": int32(100)}, LimitCapExceededOveragePercent: ptr.To(int32(10))},
		"delivery-drivers":     {Value: map[string]any{"type": "number", "value": int32(5)}, LimitCapExceededOveragePercent: ptr.To(int32(10))},
		"locations":            {Value: map[string]any{"type": "number", "value": int32(3)}, LimitCapExceededOveragePercent: ptr.To(int32(10))},
		"monthly-reservations": {Value: map[string]any{"type": "number", "value": int32(300)}, LimitCapExceededOveragePercent: ptr.To(int32(10))},
		"tables-per-location":  {Value: map[string]any{"type": "number", "value": int32(40)}, LimitCapExceededOveragePercent: ptr.To(int32(10))},
		"delivery-tracking": {
			Value: map[string]any{"type": "boolean", "value": true},
		},
		"support-tier": {
			Value: map[string]any{"type": "object", "value": map[string]any{
				"tier": "standard", "channels": []string{"email"}, "response_sla_hours": 48,
			}},
		},
	},
	"Premium": {
		"menu-items":       {Value: map[string]any{"type": "number", "value": int32(50)}, LimitCapExceededOveragePercent: ptr.To(int32(20))},
		"monthly-orders":   {Value: map[string]any{"type": "number", "value": int32(1000)}, LimitCapExceededOveragePercent: ptr.To(int32(20))},
		"delivery-drivers": {Value: map[string]any{"type": "number", "value": int32(10)}, LimitCapExceededOveragePercent: ptr.To(int32(20))},
		"locations": {
			Value:                          map[string]any{"type": "number", "value": entitlementvalue.UnlimitedThreshold},
			LimitCapExceededOveragePercent: ptr.To(entitlementvalue.UnlimitedOveragePercent),
		},
		"monthly-reservations": {Value: map[string]any{"type": "number", "value": int32(3000)}, LimitCapExceededOveragePercent: ptr.To(int32(20))},
		"tables-per-location":  {Value: map[string]any{"type": "number", "value": int32(120)}, LimitCapExceededOveragePercent: ptr.To(int32(20))},
		"delivery-tracking": {
			Value: map[string]any{"type": "boolean", "value": true},
		},
		"support-tier": {
			Value: map[string]any{"type": "object", "value": map[string]any{
				"tier": "priority", "channels": []string{"email", "slack"}, "response_sla_hours": 4,
			}},
		},
	},
}

// versionGrants is what the version at index vi of lic grants: the family's
// grants, with that version's overrides on top, less what it withholds.
func versionGrants(lic licenseDef, vi int) map[string]entitlementGrant {
	grants := maps.Clone(licenseEntitlementValues[lic.Name])
	if grants == nil {
		grants = make(map[string]entitlementGrant, len(lic.Versions[vi].Grants))
	}
	maps.Copy(grants, lic.Versions[vi].Grants)
	for _, slug := range lic.Versions[vi].Withholds {
		delete(grants, slug)
	}
	return grants
}

// ── Add-ons ────────────────────────────────────────────────────────────────

// addonDef is one add-on family of one version, the way the captures sell it:
// the version CreateAddon creates, which opens its family under its own slug,
// then its prices, what one unit grants, the license families it fits, and
// whether the public catalogue lists the family. Prices are shaped like a
// license's (createaddonprice.NewAddonPrice has a prices.Draft's fields).
type addonDef struct {
	Addon      createaddon.NewAddon
	Prices     []prices.Draft
	Grants     []assignaddonentitlement.NewAddonGrant
	Compatible []string
	Public     bool
}

var addons = []addonDef{
	{
		Addon: createaddon.NewAddon{
			Name:        "Extra delivery drivers",
			Slug:        ptr.To("extra-delivery-drivers"),
			Description: "Five more delivery driver accounts per pack.",
			VersionName: ptr.To("Packs of five"),
			IsDefault:   true,
			PricingType: addoncatalogue.PricingPaid,
			MaxQuantity: ptr.To(int32(10)),
		},
		Prices: []prices.Draft{
			flatFee("Extra delivery drivers, monthly", 1, "MONTHLY", "1900"),
			flatFee("Extra delivery drivers, yearly", 2, "ANNUAL", "19000"),
		},
		Grants: []assignaddonentitlement.NewAddonGrant{{
			EntitlementSlug: "delivery-drivers",
			AddonGrant: addoncatalogue.AddonGrant{
				Value:            map[string]any{"type": "number", "value": int32(5)},
				OverrideBehavior: "ADD",
			},
		}},
		Compatible: []string{"standard", "premium"},
		Public:     true,
	},
	{
		Addon: createaddon.NewAddon{
			Name:        "Priority support",
			Slug:        ptr.To("priority-support"),
			Description: "Phone and Slack support with a two-hour response commitment.",
			VersionName: ptr.To("Two-hour response"),
			IsDefault:   true,
			PricingType: addoncatalogue.PricingPaid,
			MaxQuantity: ptr.To(int32(1)),
		},
		Prices: []prices.Draft{
			flatFee("Priority support, monthly", 1, "MONTHLY", "9900"),
			flatFee("Priority support, yearly", 2, "ANNUAL", "99000"),
		},
		Grants: []assignaddonentitlement.NewAddonGrant{{
			EntitlementSlug: "support-tier",
			AddonGrant: addoncatalogue.AddonGrant{
				Value: map[string]any{"type": "object", "value": map[string]any{
					"tier": "priority", "channels": []string{"email", "slack", "phone"}, "response_sla_hours": 2,
				}},
				OverrideBehavior: "OVERRIDE",
			},
		}},
		Compatible: []string{"premium"},
	},
}

// ── Customers & Instances ──────────────────────────────────────────────────

// usageEntry is an instance's usage of one entitlement, and the number of
// reports that made it.
//
// Where the entitlement resets, both are the whole window's: what the instance
// would end the month at. The seed writes the share of them the month has
// already seen (at), so the console's sentence about the limit says the same
// thing whichever day the seed runs, rather than reading a month of orders on
// the 2nd. Cap is for a window that ends above a hard limit: reports past the
// limit are refused, so the counter stops there. Zero is no cap.
type usageEntry struct {
	Value      int32
	EventCount int32
	Cap        int32
}

// at is the entry once share of its window has elapsed, 1 for a lifetime
// counter. Never less than one unit in one report: an instance that reports
// something has started to by the time anyone looks.
func (u usageEntry) at(share float64) usageEntry {
	scaled := func(total int32) int32 {
		return max(1, int32(math.Round(float64(total)*share)))
	}
	u.Value, u.EventCount = scaled(u.Value), scaled(u.EventCount)
	if u.Cap > 0 {
		u.Value = min(u.Value, u.Cap)
	}
	return u
}

// windowShare is how much of ent's current window has elapsed at now: 1 for a
// lifetime counter, which has no window.
func windowShare(ent entitlementDef, now time.Time) (float64, error) {
	if ent.ResetPeriod == nil {
		return 1, nil
	}
	window, err := period.Current(now, *ent.ResetPeriod, *ent.ResetAnchor, now)
	if err != nil {
		return 0, fmt.Errorf("current window of %q: %w", ent.Slug, err)
	}
	return float64(now.Sub(window.Start)) / float64(window.End.Sub(window.Start)), nil
}

// resourceUsage is one resource's counter under an entitlement that counts
// per resource: the resource's key, as the vendor's code names it, and its
// usage.
type resourceUsage struct {
	Key        string
	Value      int32
	EventCount int32
}

// instanceAddonDef is an add-on attached to an instance, by the add-on's slug.
type instanceAddonDef struct {
	Slug     string
	Quantity int32
}

// exceptionDef is a vendor's exception on one entitlement of an instance, from
// the seed until EndsInDays later. Value is the raw JSON value the API takes.
type exceptionDef struct {
	EntitlementSlug string
	Kind            string
	Value           string
	EndsInDays      int
	Reason          string
}

type instanceDef struct {
	Slug        string
	NameSuffix  string
	Description string
	LicenseName string
	// LicenseVersion pins the instance to that version of LicenseName,
	// counting from 1. Zero, the usual case, pins it to the version the family
	// resolves to, which is what a vendor assigns a new customer. A version
	// the dataset archives can be named: it is withdrawn after its instances
	// are created, which is the only way an instance ends up on one.
	LicenseVersion int
	Environment    string
	ZoneKey        string
	// Metadata is added to the instance's metadata beside its environment:
	// the beta lists of the instances enrolled in order-forecast's beta.
	Metadata map[string]any
	// Status is the seeded operational status. An empty value
	// defaults to HEALTHY.
	Status instanceschema.InstanceStatus
	// LifecycleStage is where the customer is commercially: free text, of which
	// the console suggests and labels TRIAL, ACTIVE, AT_RISK and CHURNED. Nil
	// is unset, for the sales demo, which nobody bought.
	LifecycleStage *string
	// CreatedAt backdates the instance to the source dataset's timeline (see
	// relativeToNow) when the dataset gives it an explicit creation event.
	// Zero value means "created now" -- the dataset doesn't date every
	// instance.
	CreatedAt time.Time
	// TermEndsInDays is when the License term ends, in days from the seed;
	// negative is a term already over. Zero, the usual case, is a year after
	// the term's start (licenseTerm).
	TermEndsInDays int
	// Addons, Vouchers (by code) and Exceptions are what the instance holds on
	// top of its License. They are written last, and none needs a subscription.
	// No voucher here grants a flag: a redeemed grant decides the flag's answer
	// for the instance, over its rules.
	Addons     []instanceAddonDef
	Vouchers   []string
	Exceptions []exceptionDef
	// UsageValues maps entitlement slug → usage value/event-count for this
	// instance. Only NUMBER-type entitlements that count per instance need
	// usage values, and never a combined one, which is computed.
	UsageValues map[string]usageEntry
	// ResourceUsageValues maps the slug of an entitlement that counts per
	// resource → each resource's counter, in the order they are written.
	ResourceUsageValues map[string][]resourceUsage
}

// licenseTerm is the instance's License term for a seed run at now. It starts
// when the instance was created, and lasts a year unless TermEndsInDays says
// when it ends. A term that is over is only a date to the API: the instance is
// created with it, and goes on reporting usage.
func (d instanceDef) licenseTerm(now time.Time) (start, end time.Time) {
	start = now
	if !d.CreatedAt.IsZero() {
		start = relativeToNow(d.CreatedAt, now)
	}
	if d.TermEndsInDays != 0 {
		return start, now.AddDate(0, 0, d.TermEndsInDays)
	}
	return start, start.AddDate(1, 0, 0)
}

// MetadataPayload is the metadata the instance is created with.
func (d instanceDef) MetadataPayload() map[string]any {
	payload := map[string]any{"environment": d.Environment}
	maps.Copy(payload, d.Metadata)
	return payload
}

type customerDef struct {
	Name               string
	Slug               string
	ExternalCustomerID *string
	Domain             string
	BillingEmail       string
	Instances          []instanceDef
}

// The fleet gives each of the console's signals an instance to show it on:
// two at a hard limit, three at or past a warning threshold, one term over, one
// ending within a month and two within six, one instance degraded and one in
// maintenance, one License version archived. Every address is on .example.
var customers = []customerDef{
	{
		Name:               "Sakura Tokyo",
		Slug:               "sakura-tokyo",
		ExternalCustomerID: ptr.To("crm-1024"),
		Domain:             "sakura-tokyo.example",
		BillingEmail:       "finance@sakura-tokyo.example",
		Instances: []instanceDef{
			{
				Slug: "sakura-tokyo-prod", NameSuffix: "Production",
				Description: "Production environment for the Sakura Tokyo restaurant group.",
				LicenseName: "Premium", Environment: "production", ZoneKey: zoneKeySakuraDedicated,
				Status:         instanceschema.InstanceStatusHealthy,
				LifecycleStage: ptr.To("ACTIVE"),
				CreatedAt:      time.Date(2026, 7, 2, 9, 0, 0, 0, time.UTC),
				Metadata:       map[string]any{"betaAccess": []string{betaFlagSlug}},
				UsageValues: map[string]usageEntry{
					"menu-items":           {Value: 42, EventCount: 12},
					"monthly-orders":       {Value: 730, EventCount: 730},
					"delivery-drivers":     {Value: 8, EventCount: 5},
					"locations":            {Value: 3, EventCount: 3},
					"monthly-reservations": {Value: 1180, EventCount: 8},
				},
				ResourceUsageValues: map[string][]resourceUsage{
					"tables-per-location": {
						{Key: "shibuya", Value: 120, EventCount: 6},
						{Key: "ginza", Value: 46, EventCount: 4},
						{Key: "shinjuku", Value: 32, EventCount: 3},
					},
				},
			},
			{
				Slug: "sakura-tokyo-demo", NameSuffix: "Demo",
				Description: "Sales demo environment for the Sakura Tokyo group — same customer, a smaller license.",
				LicenseName: "Starter", Environment: "demo", ZoneKey: zoneKeySharedAPAC,
				Status:    instanceschema.InstanceStatusMaintenance,
				CreatedAt: time.Date(2026, 7, 2, 9, 20, 0, 0, time.UTC),
				// Over since last week, and nobody has decided what comes next.
				TermEndsInDays: -5,
				UsageValues: map[string]usageEntry{
					"menu-items":           {Value: 3, EventCount: 3},
					"monthly-orders":       {Value: 7, EventCount: 7},
					"delivery-drivers":     {Value: 1, EventCount: 1},
					"locations":            {Value: 1, EventCount: 1},
					"monthly-reservations": {Value: 12, EventCount: 4},
				},
				ResourceUsageValues: map[string][]resourceUsage{
					"tables-per-location": {
						{Key: "shibuya", Value: 8, EventCount: 2},
					},
				},
			},
		},
	},
	{
		Name:               "Ninja Osaka",
		Slug:               "ninja-osaka",
		ExternalCustomerID: ptr.To("crm-2048"),
		Domain:             "ninja-osaka.example",
		BillingEmail:       "admin@ninja-osaka.example",
		Instances: []instanceDef{
			{
				Slug: "ninja-osaka-prod", NameSuffix: "Production",
				Description: "Production environment for Ninja Osaka.",
				LicenseName: "Starter", Environment: "production", ZoneKey: zoneKeySharedAPAC,
				Status:         instanceschema.InstanceStatusHealthy,
				LifecycleStage: ptr.To("ACTIVE"),
				CreatedAt:      time.Date(2026, 7, 2, 9, 10, 0, 0, time.UTC),
				Metadata:       map[string]any{"betaOptIn": []string{betaFlagSlug}},
				UsageValues: map[string]usageEntry{
					"menu-items":       {Value: 5, EventCount: 4},
					"monthly-orders":   {Value: 18, EventCount: 18},
					"delivery-drivers": {Value: 1, EventCount: 1},
					"locations":        {Value: 1, EventCount: 1},
					// Sixty bookings a month against Starter's hard fifty.
					"monthly-reservations": {Value: 60, EventCount: 8, Cap: 50},
				},
				ResourceUsageValues: map[string][]resourceUsage{
					"tables-per-location": {
						{Key: "namba", Value: 14, EventCount: 3},
					},
				},
			},
			{
				// On a version newer than the one its family serves: Standard
				// still puts v1 forward, and this pilot runs v2 for its courier
				// tracking. Created after the production instance, which stays
				// the customer's primary one for flag targeting.
				Slug: "ninja-osaka-delivery", NameSuffix: "Delivery Pilot",
				Description: "Ninja Osaka's delivery pilot, on Standard v2 for its courier tracking.",
				LicenseName: "Standard", LicenseVersion: 2, Environment: "staging", ZoneKey: zoneKeySharedAPAC,
				// The one instance of the dataset that is not well: a pilot, on
				// staging, so that no customer's production is in trouble.
				Status:         instanceschema.InstanceStatusDegraded,
				LifecycleStage: ptr.To("TRIAL"),
				CreatedAt:      time.Date(2026, 8, 18, 10, 0, 0, 0, time.UTC),
				TermEndsInDays: 120,
				// Its couriers are what it pilots: Standard's five drivers, a
				// pack of five more and the voucher's two make twelve.
				Addons:   []instanceAddonDef{{Slug: "extra-delivery-drivers", Quantity: 1}},
				Vouchers: []string{"WELCOME20", "NEW-LOCATION"},
				UsageValues: map[string]usageEntry{
					"menu-items":           {Value: 4, EventCount: 4},
					"monthly-orders":       {Value: 26, EventCount: 26},
					"delivery-drivers":     {Value: 3, EventCount: 3},
					"locations":            {Value: 1, EventCount: 1},
					"monthly-reservations": {Value: 34, EventCount: 8},
				},
				ResourceUsageValues: map[string][]resourceUsage{
					"tables-per-location": {
						{Key: "umeda", Value: 18, EventCount: 2},
					},
				},
			},
		},
	},
	{
		Name:               "Demo Restaurant",
		Slug:               "demo-restaurant",
		ExternalCustomerID: nil,
		Domain:             "demo-restaurant.example",
		BillingEmail:       "billing@demo-restaurant.example",
		Instances: []instanceDef{
			{
				Slug: "demo-restaurant-prod", NameSuffix: "Production",
				Description: "Sandbox environment used for demos and testing.",
				LicenseName: "Standard", Environment: "demo", ZoneKey: zoneKeySharedEU,
				Status:         instanceschema.InstanceStatusHealthy,
				LifecycleStage: ptr.To("Onboarding"),
				// The dataset gives this one no creation date, so it isn't
				// backdated (CreatedAt left zero).

				// Invited, then turned it off: the opt-out wins.
				Metadata: map[string]any{
					"betaAccess": []string{betaFlagSlug},
					"betaOptOut": []string{betaFlagSlug},
				},
				TermEndsInDays: 45,
				Exceptions: []exceptionDef{{
					EntitlementSlug: "menu-items",
					Kind:            exceptions.KindAdd,
					Value:           "5",
					EndsInDays:      30,
					Reason:          "Festival menu: five more dishes for a month, agreed with sales.",
				}},
				UsageValues: map[string]usageEntry{
					"menu-items": {Value: 6, EventCount: 3},
					// Six orders over Standard's hundred by the end of the month,
					// within its ten percent allowance.
					"monthly-orders":       {Value: 106, EventCount: 106},
					"delivery-drivers":     {Value: 2, EventCount: 2},
					"locations":            {Value: 2, EventCount: 2},
					"monthly-reservations": {Value: 96, EventCount: 8},
				},
				ResourceUsageValues: map[string][]resourceUsage{
					"tables-per-location": {
						{Key: "downtown", Value: 38, EventCount: 5},
						{Key: "riverside", Value: 22, EventCount: 3},
					},
				},
			},
		},
	},
	{
		// An early Premium customer, still on the first version: v1 was
		// withdrawn from sale after this instance bought it, and an instance
		// keeps its version when that happens. Its fleet is at
		// v1's five-driver cap, the reason to move to v2.
		Name:               "Kappa Kyoto",
		Slug:               "kappa-kyoto",
		ExternalCustomerID: ptr.To("crm-4096"),
		Domain:             "kappa-kyoto.example",
		BillingEmail:       "accounts@kappa-kyoto.example",
		Instances: []instanceDef{
			{
				Slug: "kappa-kyoto-prod", NameSuffix: "Production",
				Description: "Production environment for Kappa Kyoto, still on the first version of Premium.",
				LicenseName: "Premium", LicenseVersion: 1, Environment: "production", ZoneKey: zoneKeySharedAPAC,
				Status:         instanceschema.InstanceStatusHealthy,
				LifecycleStage: ptr.To("AT_RISK"),
				CreatedAt:      time.Date(2026, 5, 12, 9, 0, 0, 0, time.UTC),
				TermEndsInDays: 12,
				Vouchers:       []string{"PEAK-SEASON"},
				UsageValues: map[string]usageEntry{
					"menu-items":           {Value: 31, EventCount: 9},
					"monthly-orders":       {Value: 412, EventCount: 412},
					"delivery-drivers":     {Value: 5, EventCount: 5},
					"locations":            {Value: 2, EventCount: 2},
					"monthly-reservations": {Value: 654, EventCount: 8},
				},
				ResourceUsageValues: map[string][]resourceUsage{
					"tables-per-location": {
						{Key: "gion", Value: 56, EventCount: 4},
						{Key: "arashiyama", Value: 24, EventCount: 2},
					},
				},
			},
		},
	},
}

// usageEntitlementOrder defines the deterministic iteration order for usage
// values, avoiding map iteration non-determinism. monthly-activity is not in
// it: a combined entitlement is computed from its sources, never reported on.
//
// Every instance with usage has its monthly reservations too, beside its
// orders: a booking system reports them once a day, in batches, hence eight
// reports for most of a month's count. Each instance has a table counter for
// each of its locations, as many as its locations usage says, and three sit
// at or near their License's limit: Sakura Tokyo's Shibuya flagship at
// Premium's 120, Ninja Osaka's Namba at 14 of Starter's hard 15, and the demo
// restaurant's downtown site at 38 of Standard's 40.
var usageEntitlementOrder = []string{"menu-items", "monthly-orders", "delivery-drivers", "locations", "monthly-reservations"}

// resourceUsageEntitlementOrder is usageEntitlementOrder for the entitlements
// that count per resource.
var resourceUsageEntitlementOrder = []string{"tables-per-location"}

// ── Deployment Zones ───────────────────────────────────────────────────────

// deploymentZoneDef.Type is the zone's environment class -- production,
// staging or development, the ones the console labels and feature-flag rules
// match on. Whether a zone is shared or dedicated to one customer is not an
// environment, so it is the `dedicated` metadata field instead.
type deploymentZoneDef struct {
	Key               string
	Name              string
	Type              string
	Description       string
	Region            string
	ComplianceProfile string
	Dedicated         bool
}

func (d deploymentZoneDef) MetadataPayload() map[string]any {
	return map[string]any{
		"region":             d.Region,
		"compliance_profile": d.ComplianceProfile,
		"dedicated":          d.Dedicated,
	}
}

var deploymentZones = []deploymentZoneDef{
	{
		Key:               zoneKeySharedAPAC,
		Name:              "Shared APAC",
		Type:              "production",
		Description:       "Multi-tenant zone for APAC restaurants.",
		Region:            "ap-northeast-1",
		ComplianceProfile: "standard",
	},
	{
		Key:               zoneKeySharedEU,
		Name:              "Shared EU",
		Type:              "production",
		Description:       "Multi-tenant zone for European restaurants.",
		Region:            "eu-west-1",
		ComplianceProfile: "standard",
	},
	{
		Key:               zoneKeySakuraDedicated,
		Name:              "Sakura Dedicated",
		Type:              "production",
		Description:       "Dedicated zone for the Sakura Tokyo group.",
		Region:            "ap-northeast-1",
		ComplianceProfile: "pci-dss",
		Dedicated:         true,
	},
}

// deploymentDef is one entry in the deployment journal: one release rolled
// out to one zone. The first entry per zone (in slice order) is applied at
// zone-creation time; later ones for the same zone are replayed through
// UpdateDeploymentZone, the same path a real rollout takes.
type deploymentDef struct {
	ZoneKey        string
	ReleaseVersion string
	CreatedAt      time.Time
}

// deployments tells the progressive-rollout story: 2026.8.0 (delivery
// tracking) reaches both shared zones; the dedicated Sakura zone stays on
// 2026.7.0 -- its journal shows the pending upgrade. 2026.12.0 (table QR
// ordering) reached the first zone, Shared EU, two days before the seed, so the
// three zones are on three releases. A release's version is a name: only the
// dates here follow the seed.
var deployments = []deploymentDef{
	{ZoneKey: zoneKeySharedEU, ReleaseVersion: "2026.7.0", CreatedAt: time.Date(2026, 7, 5, 9, 0, 0, 0, time.UTC)},
	{ZoneKey: zoneKeySharedAPAC, ReleaseVersion: "2026.7.0", CreatedAt: time.Date(2026, 7, 5, 9, 30, 0, 0, time.UTC)},
	{ZoneKey: zoneKeySakuraDedicated, ReleaseVersion: "2026.7.0", CreatedAt: time.Date(2026, 7, 8, 8, 0, 0, 0, time.UTC)},
	{ZoneKey: zoneKeySharedEU, ReleaseVersion: "2026.8.0", CreatedAt: time.Date(2026, 8, 12, 9, 0, 0, 0, time.UTC)},
	{ZoneKey: zoneKeySharedAPAC, ReleaseVersion: "2026.8.0", CreatedAt: time.Date(2026, 8, 13, 9, 0, 0, 0, time.UTC)},
	{ZoneKey: zoneKeySharedEU, ReleaseVersion: "2026.12.0", CreatedAt: time.Date(2026, 9, 6, 0, 0, 0, 0, time.UTC)},
}

// ── Releases & Components ─────────────────────────────────────────────────

type releaseComponentPatchOp string

const (
	opAdd    releaseComponentPatchOp = "add"
	opRemove releaseComponentPatchOp = "remove"
)

// componentPatch changes what a release ships relative to its previous
// release: an add creates a component and bundles it, a remove takes out one
// the release inherited.
//
// PreviousSlug, on an add, names the component the new one is the next version
// of. It is created as that component's successor (previous_component_id),
// which is how the catalogue shows a component's version chain. It does not
// take the older version out of the release -- a remove patch does -- so a
// release that upgrades a component carries both patches.
type componentPatch struct {
	Op           releaseComponentPatchOp
	Name         *string
	Version      *string
	Slug         *string
	Description  *string
	PreviousSlug *string
	RemoveSlug   *string
}

// releaseDef.Slug is fixed rather than generated, for the reason licenseDef's
// is: a release created without one gets its version plus six random
// characters, so every seed would give the same release a new address and
// nothing could link to one.
//
// ReleaseNote is Markdown, what the vendor tells its customers. A release takes
// it when it is created and never after; empty is none.
type releaseDef struct {
	Slug            string
	Version         string
	Description     string
	ReleaseNote     string
	PreviousVersion string
	Patches         []componentPatch
}

func addComp(name, version, slug, description string) componentPatch {
	return componentPatch{
		Op:          opAdd,
		Name:        ptr.To(name),
		Version:     ptr.To(version),
		Slug:        ptr.To(slug),
		Description: ptr.To(description),
	}
}

// nextComp adds the next version of the component slugged previousSlug.
func nextComp(previousSlug, name, version, slug, description string) componentPatch {
	patch := addComp(name, version, slug, description)
	patch.PreviousSlug = ptr.To(previousSlug)
	return patch
}

func removeComp(slug string) componentPatch {
	return componentPatch{Op: opRemove, RemoveSlug: ptr.To(slug)}
}

var releases = []releaseDef{
	{
		Slug:        "r-2026-7-0",
		Version:     "2026.7.0",
		Description: "July platform release.",
		Patches: []componentPatch{
			addComp("API", "2026.7.0", "api-2026-7-0", "Core ordering and kitchen API."),
			addComp("Web App", "2026.7.0", "web-app-2026-7-0", "Customer-facing ordering web app."),
			addComp("Kitchen Display", "1.2.0", "kitchen-display-1-2-0", "Kitchen display system."),
			addComp("Delivery Service", "0.9.0", "delivery-service-0-9-0", "Driver dispatch (beta)."),
		},
	},
	{
		// Upgrades three of July's four components and keeps Kitchen Display.
		// Each new version replaces the one it follows, so the release ships
		// four components, one version of each, as July did.
		Slug:            "r-2026-8-0",
		Version:         "2026.8.0",
		PreviousVersion: "2026.7.0",
		Description:     "Introduces real-time delivery tracking.",
		ReleaseNote: `## Real-time delivery tracking

Your guests now follow their order on a map, from the kitchen to their door.

- **Live positions.** The driver's position updates while the order is on its way.
- **Fewer calls.** The order page gives the expected arrival time.

Delivery tracking is part of Premium, and of Standard v2.
`,
		Patches: []componentPatch{
			removeComp("api-2026-7-0"),
			nextComp("api-2026-7-0", "API", "2026.8.0", "api-2026-8-0", "Adds delivery tracking endpoints."),
			removeComp("web-app-2026-7-0"),
			nextComp("web-app-2026-7-0", "Web App", "2026.8.0", "web-app-2026-8-0", "Delivery tracking UI."),
			removeComp("delivery-service-0-9-0"),
			nextComp("delivery-service-0-9-0", "Delivery Service", "1.0.0", "delivery-service-1-0-0", "GA: real-time position streaming."),
		},
	},
	{
		// Upgrades the two components guests order through, and keeps the rest.
		Slug:            "r-2026-12-0",
		Version:         "2026.12.0",
		PreviousVersion: "2026.8.0",
		Description:     "Lets guests order from their table with a QR code.",
		ReleaseNote: `## Order from the table

Guests scan the code on their table, order and pay without waiting for a waiter.

- **One code per table.** Print them from your restaurant's settings.
- **Straight to the kitchen.** An order carries its table number to the kitchen display.

### Fixed

- A reservation moved to another day keeps its table.
`,
		Patches: []componentPatch{
			removeComp("api-2026-8-0"),
			nextComp("api-2026-8-0", "API", "2026.12.0", "api-2026-12-0", "Adds table ordering endpoints."),
			removeComp("web-app-2026-8-0"),
			nextComp("web-app-2026-8-0", "Web App", "2026.12.0", "web-app-2026-12-0", "Ordering from a table's QR code."),
		},
	},
}

// releaseBundles is what each release ships, keyed by version, as component
// slugs: what its previous release shipped, with its own patches applied in
// order. Releases are listed oldest first, and a release whose previous one
// comes later is refused here. seedReleases bundles exactly this, and
// data_test.go reads it, so the two cannot disagree on what a release
// contains.
func releaseBundles() (map[string][]string, error) {
	bundles := make(map[string][]string, len(releases))

	for _, rel := range releases {
		var slugs []string
		if rel.PreviousVersion != "" {
			inherited, ok := bundles[rel.PreviousVersion]
			if !ok {
				return nil, fmt.Errorf("release %q references unknown previous version %q", rel.Version, rel.PreviousVersion)
			}
			slugs = slices.Clone(inherited)
		}

		for _, patch := range rel.Patches {
			switch patch.Op {
			case opAdd:
				slugs = append(slugs, *patch.Slug)
			case opRemove:
				i := slices.Index(slugs, *patch.RemoveSlug)
				if i < 0 {
					return nil, fmt.Errorf("release %q cannot remove component %q, which it does not bundle", rel.Version, *patch.RemoveSlug)
				}
				slugs = slices.Delete(slugs, i, i+1)
			default:
				return nil, fmt.Errorf("release %q has an unsupported component patch op %q", rel.Version, patch.Op)
			}
		}

		bundles[rel.Version] = slugs
	}

	return bundles, nil
}

// ── Feature Flags ──────────────────────────────────────────────────────────

// featureFlags are the dataset's flags for a seed run at now. Between them they
// raise every signal the console ranks its flag list by, except evaluations,
// which only an evaluation makes: a dated rollout running, one complete and one
// scheduled, a rule naming a License version, a flag turned off, variants
// nothing serves, a flag without a rule, and a flag a voucher grants.
//
// The first eight are what examples and sample applications are written
// against: their rules and defaults do not move (data_test.go pins them), and
// whatever else a page needs goes on a flag of its own, after them.
func featureFlags(now time.Time) []schema.FeatureFlag {
	return []schema.FeatureFlag{
		// 1. Delivery Tracking Enabled — boolean, reads the delivery-tracking
		// entitlement directly (the canonical flag-reads-entitlement chain).
		{
			Name:        "Delivery Tracking Enabled",
			Slug:        "delivery-tracking-enabled",
			Type:        "boolean",
			Enabled:     true,
			EventName:   "delivery-tracking-enabled.evaluated",
			Description: ptr.To("Gates the real-time delivery tracking UI. Reads the delivery-tracking entitlement."),
			Variants: []schema.Variant{
				{Name: "on", Value: true, Description: "Delivery tracking is visible"},
				{Name: "off", Value: false, Description: "Delivery tracking is hidden"},
			},
			Targetings: schema.Targetings{
				schema.NewBasicTargeting("Delivery tracking entitlement granted", "__kaiten.entitlements['delivery-tracking'] == true", "on"),
			},
			DefaultVariant: &schema.DefaultVariant{
				Type:  schema.BasicType,
				Value: schema.BasicVariant("off"),
			},
		},

		// 2. Analytics Dashboard Enabled — boolean, anchored on the customer
		// (not the entitlement) so it matches every instance of that customer.
		{
			Name:        "Analytics Dashboard Enabled",
			Slug:        "analytics-dashboard-enabled",
			Type:        "boolean",
			Enabled:     true,
			EventName:   "analytics-dashboard-enabled.evaluated",
			Description: ptr.To("Enables the analytics dashboard for high-volume customers."),
			Variants: []schema.Variant{
				{Name: "on", Value: true, Description: "Analytics dashboard is visible"},
				{Name: "off", Value: false, Description: "Analytics dashboard is hidden"},
			},
			Targetings: schema.Targetings{
				schema.NewBasicTargeting("Sakura Tokyo, high order volume", "__kaiten.customer.slug == 'sakura-tokyo' && orderCount > 10", "on"),
			},
			DefaultVariant: &schema.DefaultVariant{
				Type:  schema.BasicType,
				Value: schema.BasicVariant("off"),
			},
		},

		// 3. New Ordering Flow — boolean, one customer opted in.
		{
			Name:        "New Ordering Flow",
			Slug:        "new-ordering-flow",
			Type:        "boolean",
			Enabled:     true,
			EventName:   "new-ordering-flow.evaluated",
			Description: ptr.To("Progressive rollout of the redesigned ordering flow."),
			Variants: []schema.Variant{
				{Name: "on", Value: true, Description: "Redesigned ordering flow"},
				{Name: "off", Value: false, Description: "Legacy ordering flow"},
			},
			Targetings: schema.Targetings{
				schema.NewBasicTargeting("Demo Restaurant", "__kaiten.customer.slug == 'demo-restaurant'", "on"),
			},
			DefaultVariant: &schema.DefaultVariant{
				Type:  schema.BasicType,
				Value: schema.BasicVariant("off"),
			},
		},

		// 4. Random Discount — boolean, 50/50 experiment.
		{
			Name:        "Random Discount",
			Slug:        "random-discount",
			Type:        "boolean",
			Enabled:     true,
			EventName:   "random-discount.evaluated",
			Description: ptr.To("50/50 experiment applying a surprise discount at checkout."),
			Variants: []schema.Variant{
				{Name: "on", Value: true, Description: "Surprise discount applied"},
				{Name: "off", Value: false, Description: "No surprise discount"},
			},
			Targetings: schema.Targetings{
				schema.NewRolloutPercentageTargeting("50/50 rollout", "true", map[string]int64{"on": 50, "off": 50}),
			},
			DefaultVariant: &schema.DefaultVariant{
				Type:  schema.BasicType,
				Value: schema.BasicVariant("off"),
			},
		},

		// 5. Promo Banner — object, style differs for paying plans.
		{
			Name:        "Promo Banner",
			Slug:        "promo-banner",
			Type:        "object",
			Enabled:     true,
			EventName:   "promo-banner.evaluated",
			Description: ptr.To("Controls the in-app promotional banner style and message."),
			Variants: []schema.Variant{
				{
					Name:        "control",
					Description: "Default welcome banner",
					Value:       map[string]any{"bannerText": "Welcome to Kaiten Sushi", "bannerColor": "#070708"},
				},
				{
					Name:        "salmon-week",
					Description: "Salmon week promotional banner",
					Value:       map[string]any{"bannerText": "Fresh salmon week — new arrivals daily", "bannerColor": "#C91D21"},
				},
			},
			Targetings: schema.Targetings{
				schema.NewBasicTargeting("Standard or Premium license", "__kaiten.license.familySlug in ['standard', 'premium']", "salmon-week"),
			},
			DefaultVariant: &schema.DefaultVariant{
				Type:  schema.BasicType,
				Value: schema.BasicVariant("control"),
			},
		},

		// 6. Discount Campaign — object, seasonal campaign for Premium. The variant
		// keeps its name whatever the season, since rules and products name it; the
		// campaign's end follows the seed's day, so it is never over on a new seed.
		{
			Name:        "Discount Campaign",
			Slug:        "discount-campaign",
			Type:        "object",
			Enabled:     true,
			EventName:   "discount-campaign.evaluated",
			Description: ptr.To("Seasonal discount configuration: percentage, label, end date."),
			Variants: []schema.Variant{
				{
					Name:        "none",
					Description: "No active campaign",
					Value:       map[string]any{"percentage": 0, "label": "", "endsAt": nil},
				},
				{
					Name:        "autumn-10",
					Description: "Seasonal 10% discount",
					Value: map[string]any{
						"percentage": 10, "label": "Seasonal special",
						"endsAt": relativeDay(time.Date(2026, 11, 1, 0, 0, 0, 0, time.UTC), now).Add(-time.Second).Format(time.RFC3339),
					},
				},
			},
			Targetings: schema.Targetings{
				schema.NewBasicTargeting("Premium license", "__kaiten.license.familySlug == 'premium'", "autumn-10"),
			},
			DefaultVariant: &schema.DefaultVariant{
				Type:  schema.BasicType,
				Value: schema.BasicVariant("none"),
			},
		},

		// 7. Loyalty Offer — object, reward for returning customers.
		{
			Name:        "Loyalty Offer",
			Slug:        "loyalty-offer",
			Type:        "object",
			Enabled:     true,
			EventName:   "loyalty-offer.evaluated",
			Description: ptr.To("Loyalty reward configuration for returning customers."),
			Variants: []schema.Variant{
				{
					Name:        "none",
					Description: "No loyalty reward yet",
					Value:       map[string]any{"reward": nil, "threshold": nil},
				},
				{
					Name:        "free-maki",
					Description: "Free maki roll after 10 orders",
					Value:       map[string]any{"reward": "free-maki-roll", "threshold": 10},
				},
			},
			Targetings: schema.Targetings{
				schema.NewBasicTargeting("10+ orders", "orderCount >= 10", "free-maki"),
			},
			DefaultVariant: &schema.DefaultVariant{
				Type:  schema.BasicType,
				Value: schema.BasicVariant("none"),
			},
		},

		// 8. Order Forecast — boolean, a feature in public beta. The instance's
		// beta lists decide, first match wins: a customer's opt-out comes before
		// the vendor's invitation, which comes before the customer's own opt-in.
		// Each rule first checks that the evaluation names an instance, so one
		// that names none reads the default without a rule failing. Its title and
		// description are the copy a product shows in its own list of betas.
		{
			Name:        "Order Forecast",
			Slug:        betaFlagSlug,
			Type:        "boolean",
			Enabled:     true,
			EventName:   betaFlagSlug + ".evaluated",
			Description: ptr.To("Forecasts tomorrow's orders from the last weeks."),
			Metadata: map[string]any{
				"stage":       "public_beta",
				"title":       "Order forecast",
				"description": "See tomorrow's expected orders, worked out from your restaurant's last weeks.",
			},
			Variants: []schema.Variant{
				{Name: "on", Value: true, Description: "Order forecast is visible"},
				{Name: "off", Value: false, Description: "Order forecast is hidden"},
			},
			Targetings: schema.Targetings{
				schema.NewBasicTargeting("Opted out", betaListRule("betaOptOut"), "off"),
				schema.NewBasicTargeting("Invited", betaListRule("betaAccess"), "on"),
				schema.NewBasicTargeting("Opted in", betaListRule("betaOptIn"), "on"),
			},
			DefaultVariant: &schema.DefaultVariant{
				Type:  schema.BasicType,
				Value: schema.BasicVariant("off"),
			},
		},

		// 9. Table QR Ordering — boolean, tied to one License version: only the
		// version named reads on, not the next one of its family. It is the one rule
		// here that reads __kaiten.license.slug, for the console to point out; every
		// other targets the product by its family.
		{
			Name:        "Table QR Ordering",
			Slug:        versionRuleFlagSlug,
			Type:        "boolean",
			Enabled:     true,
			EventName:   versionRuleFlagSlug + ".evaluated",
			Description: ptr.To("Lets guests order from their table with a QR code. Sold with Standard v2 only."),
			Variants: []schema.Variant{
				{Name: "on", Value: true, Description: "Table QR ordering is available"},
				{Name: "off", Value: false, Description: "Table QR ordering is hidden"},
			},
			Targetings: schema.Targetings{
				schema.NewBasicTargeting("Standard v2", "__kaiten.license.slug == 'standard-v2'", "on"),
			},
			DefaultVariant: &schema.DefaultVariant{
				Type:  schema.BasicType,
				Value: schema.BasicVariant("off"),
			},
		},

		// 10. Legacy Loyalty Points — object, turned off since Loyalty Offer took
		// over, with a variant nothing serves any more.
		{
			Name:        "Legacy Loyalty Points",
			Slug:        "legacy-loyalty-points",
			Type:        "object",
			Enabled:     false,
			EventName:   "legacy-loyalty-points.evaluated",
			Description: ptr.To("Points on every order. Replaced by Loyalty Offer, and turned off."),
			Variants: []schema.Variant{
				{Name: "none", Description: "No points", Value: map[string]any{"pointsPerOrder": 0}},
				{Name: "single", Description: "One point per order", Value: map[string]any{"pointsPerOrder": 1}},
				{Name: "double", Description: "Two points per order, for a launch month long over", Value: map[string]any{"pointsPerOrder": 2}},
			},
			Targetings: schema.Targetings{
				schema.NewBasicTargeting("Standard or Premium license", "__kaiten.license.familySlug in ['standard', 'premium']", "single"),
			},
			DefaultVariant: &schema.DefaultVariant{
				Type:  schema.BasicType,
				Value: schema.BasicVariant("none"),
			},
		},

		// 11. Restaurant Theme — string, no rule yet: every restaurant is classic
		// until the vendor adds one, which is what matsuri waits for.
		{
			Name:        "Restaurant Theme",
			Slug:        "restaurant-theme",
			Type:        "string",
			Enabled:     true,
			EventName:   "restaurant-theme.evaluated",
			Description: ptr.To("The look of a restaurant in Kaiten Sushi: classic, or matsuri for a festival season."),
			Metadata:    map[string]any{},
			Variants: []schema.Variant{
				{Name: "classic", Value: "classic", Description: "The usual Kaiten Sushi look"},
				{Name: "matsuri", Value: "matsuri", Description: "Festival colours: lantern red and gold"},
			},
			Targetings: schema.Targetings{},
			DefaultVariant: &schema.DefaultVariant{
				Type:  schema.BasicType,
				Value: schema.BasicVariant("classic"),
			},
		},

		// 12 to 14. One dated rollout in each state, for the rollout calendar.
		datedRolloutFlag(now, "Group Ordering", "group-ordering",
			"Lets several guests add dishes to one order. Reaching the Standard restaurants over a month.",
			// Running: started eight days ago, ends in three weeks.
			"Standard restaurants", "__kaiten.license.familySlug == 'standard'",
			time.Date(2026, 8, 31, 0, 0, 0, 0, time.UTC), time.Date(2026, 9, 29, 0, 0, 0, 0, time.UTC)),
		datedRolloutFlag(now, "Allergen Labels", "allergen-labels",
			"Shows each dish's allergens on the menu. Open to every Premium restaurant.",
			// Complete for eight days, and still there: a rule to clean up.
			"Premium restaurants", "__kaiten.license.familySlug == 'premium'",
			time.Date(2026, 8, 17, 0, 0, 0, 0, time.UTC), time.Date(2026, 8, 31, 0, 0, 0, 0, time.UTC)),
		datedRolloutFlag(now, "Reservation Reminders", "reservation-reminders",
			"Reminds guests of their table the day before. Opens to every restaurant over two days.",
			// Scheduled: starts in six days.
			"Every restaurant", "true",
			time.Date(2026, 9, 14, 0, 0, 0, 0, time.UTC), time.Date(2026, 9, 16, 0, 0, 0, 0, time.UTC)),
	}
}

// datedRolloutFlag is a boolean flag whose one rule moves whoever it matches from
// off to on between two days of the dataset's time (relativeDay).
func datedRolloutFlag(now time.Time, name, slug, description, ruleName, rule string, from, to time.Time) schema.FeatureFlag {
	return schema.FeatureFlag{
		Name:        name,
		Slug:        slug,
		Type:        "boolean",
		Enabled:     true,
		EventName:   slug + ".evaluated",
		Description: ptr.To(description),
		Variants: []schema.Variant{
			{Name: "on", Value: true, Description: name + " is available"},
			{Name: "off", Value: false, Description: name + " is hidden"},
		},
		Targetings: schema.Targetings{
			schema.NewRolloutDateTargeting(ruleName, rule,
				&schema.RolloutStep{Variant: "off", Percentage: 0, Date: relativeDay(from, now)},
				&schema.RolloutStep{Variant: "on", Percentage: 100, Date: relativeDay(to, now)}),
		},
		DefaultVariant: &schema.DefaultVariant{
			Type:  schema.BasicType,
			Value: schema.BasicVariant("off"),
		},
	}
}

// betaFlagSlug is the dataset's flag in public beta.
const betaFlagSlug = "order-forecast"

// versionRuleFlagSlug is the dataset's one flag whose rule names a License
// version rather than its family.
const versionRuleFlagSlug = "table-qr-ordering"

// betaListRule matches an instance whose metadata list key names the beta.
func betaListRule(key string) string {
	return "has(__kaiten.instance) && has(__kaiten.instance.metadata." + key + ") && '" +
		betaFlagSlug + "' in __kaiten.instance.metadata." + key
}

// ── Vouchers ───────────────────────────────────────────────────────────────

// voucherDef is a voucher as CreateVoucher takes it, published once created.
// The license versions it applies to are named by slug, their ids existing only
// once the seed has created them, and ExpiresAt is in the dataset's time (see
// relativeToNow).
type voucherDef struct {
	Draft              vouchercatalogue.VoucherDraft
	ApplicableLicenses []string
}

// vouchers are the captures' five. A code under twelve characters, separators
// left out, can be guessed, so each such code is bounded by maxRedemptions or
// expiresAt, which create-voucher requires (CreateVoucher.WeakCodeUnbounded).
var vouchers = []voucherDef{
	{
		Draft: vouchercatalogue.VoucherDraft{
			Code:               ptr.To("WELCOME20"),
			Name:               "Welcome offer",
			Description:        ptr.To("20 % off the first three months of Standard."),
			VoucherType:        vouchercatalogue.TypePrice,
			Duration:           vouchercatalogue.DurationRepeating,
			DurationInPeriods:  ptr.To(int32(3)),
			MaxRedemptions:     ptr.To(int32(200)),
			PriceDiscountType:  ptr.To(vouchercatalogue.DiscountPercentage),
			PriceDiscountValue: ptr.To("20"),
			PriceAppliesTo:     ptr.To("LICENSE_BASE"),
		},
		ApplicableLicenses: []string{"standard", "standard-v2"},
	},
	{
		Draft: vouchercatalogue.VoucherDraft{
			Code:              ptr.To("PEAK-SEASON"),
			Name:              "Peak season",
			Description:       ptr.To("200 more orders for the summer festival month."),
			VoucherType:       vouchercatalogue.TypeBoost,
			Duration:          vouchercatalogue.DurationRepeating,
			DurationInPeriods: ptr.To(int32(1)),
			MaxRedemptions:    ptr.To(int32(25)),
			Grants:            []vouchercatalogue.Grant{{EntitlementSlug: "monthly-orders", ModifierType: "ADD", ModifierValue: ptr.To("200")}},
		},
		ApplicableLicenses: []string{"premium", "premium-v2"},
	},
	{
		Draft: vouchercatalogue.VoucherDraft{
			Code:              ptr.To("TRACKING-PILOT"),
			Name:              "Delivery tracking pilot",
			Description:       ptr.To("Delivery tracking turned on for two months of a Starter."),
			VoucherType:       vouchercatalogue.TypeFlagGrant,
			Duration:          vouchercatalogue.DurationRepeating,
			DurationInPeriods: ptr.To(int32(2)),
			FlagGrants:        []vouchercatalogue.FlagGrant{{FlagSlug: "delivery-tracking-enabled", Variant: "on"}},
		},
		ApplicableLicenses: []string{"starter"},
	},
	{
		Draft: vouchercatalogue.VoucherDraft{
			Code:               ptr.To("NEW-LOCATION"),
			Name:               "New location bundle",
			Description:        ptr.To("10 % off three invoices and two more delivery drivers, for a second location."),
			VoucherType:        vouchercatalogue.TypeComposite,
			Duration:           vouchercatalogue.DurationRepeating,
			DurationInPeriods:  ptr.To(int32(3)),
			MaxRedemptions:     ptr.To(int32(100)),
			PriceDiscountType:  ptr.To(vouchercatalogue.DiscountPercentage),
			PriceDiscountValue: ptr.To("10"),
			PriceAppliesTo:     ptr.To("LICENSE_BASE"),
			Grants:             []vouchercatalogue.Grant{{EntitlementSlug: "delivery-drivers", ModifierType: "ADD", ModifierValue: ptr.To("2")}},
		},
		ApplicableLicenses: []string{"standard", "standard-v2"},
	},
	{
		// Expired a week before the dataset's today. It is published like the
		// others, and its expiresAt alone makes it unredeemable: the status
		// reads EXPIRED once the billing lifecycle job of a stack with billing
		// on records it, as it does for any voucher.
		Draft: vouchercatalogue.VoucherDraft{
			Code:               ptr.To("SUMMER-FESTIVAL"),
			Name:               "Summer festival",
			Description:        ptr.To("10.00 EUR off one invoice, during the summer festival."),
			VoucherType:        vouchercatalogue.TypePrice,
			Duration:           vouchercatalogue.DurationOnce,
			ExpiresAt:          ptr.To(time.Date(2026, 8, 31, 23, 59, 59, 0, time.UTC)),
			PriceDiscountType:  ptr.To(vouchercatalogue.DiscountFixed),
			PriceDiscountValue: ptr.To("1000"),
			Currency:           ptr.To("EUR"),
			PriceAppliesTo:     ptr.To("LICENSE_BASE"),
		},
	},
}
