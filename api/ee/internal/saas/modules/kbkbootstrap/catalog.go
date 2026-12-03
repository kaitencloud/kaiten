package kbkbootstrap

import (
	"github.com/kaitencloud/kaiten/api/pkg/dogfooding"
	sdk "github.com/kaitencloud/sdk-go"
)

// Entitlement group slugs. Groups are the storefront's category axis: the quotas and
// the contract are what a customer sees on a pricing page, the catalog objects and
// the platform usage are the long tail customer-facing components collapse.
//
// Aliased from Core for the reason the entitlement slugs below are: an
// entitlement names its groups by slug, and Core's catalogue is what a
// reporting deployment is checked against.
const (
	GroupQuotasSlug         = dogfooding.GroupQuotasSlug
	GroupCatalogObjectsSlug = dogfooding.GroupCatalogObjectsSlug
	GroupContractSlug       = dogfooding.GroupContractSlug
	GroupPlatformUsageSlug  = dogfooding.GroupPlatformUsageSlug
)

// Group is a customer-facing entitlement category.
type Group struct {
	Name        string
	Slug        string
	Description string
}

var groups = []Group{
	{Name: "Quotas", Slug: GroupQuotasSlug, Description: "The commercial axes that differ between licenses"},
	{Name: "Catalog objects", Slug: GroupCatalogObjectsSlug, Description: "Objects declared in your catalog, counted for enforcement and monitoring"},
	{Name: "Contract", Slug: GroupContractSlug, Description: "The terms attached to your license: audit retention, support, SLA"},
	{Name: "Platform usage", Slug: GroupPlatformUsageSlug, Description: "Whether your organization actually uses Kaiten"},
}

// Groups returns the entitlement groups the catalog's entitlements belong to. They
// are created before any entitlement, because an entitlement names its groups by
// slug and the create fails if one does not exist yet.
func Groups() []Group {
	return append([]Group(nil), groups...)
}

// The catalog's slugs, aliased from Core.
//
// Aliases, not copies. Core declares these strings in pkg/dogfooding and both
// sides import them, so a rename there stops this package compiling instead of
// silently producing a catalogue Core does not report against. The local names
// are kept because the catalogue below and its tests read better without
// qualified identifiers.
const (
	CustomerSlug = dogfooding.CustomerEntitlementSlug
	InstanceSlug = dogfooding.InstanceEntitlementSlug
	LicenseSlug  = dogfooding.LicenseEntitlementSlug
	WebhookSlug  = dogfooding.WebhookEntitlementSlug
	SeatSlug     = dogfooding.SeatEntitlementSlug

	ServiceAccountSlug = dogfooding.ServiceAccountEntitlementSlug
	ConnectorSlug      = dogfooding.ConnectorEntitlementSlug
	MeteringEventSlug  = dogfooding.MeteringEventEntitlementSlug

	EntitlementSlug        = dogfooding.EntitlementEntitlementSlug
	LicenseEntitlementSlug = dogfooding.LicenseEntitlementEntitlementSlug
	EntitlementGroupSlug   = dogfooding.EntitlementGroupEntitlementSlug
	FeatureFlagSlug        = dogfooding.FeatureFlagEntitlementSlug
	ComponentSlug          = dogfooding.ComponentEntitlementSlug
	ReleaseSlug            = dogfooding.ReleaseEntitlementSlug
	DeploymentZoneSlug     = dogfooding.DeploymentZoneEntitlementSlug

	AuditRetentionSlug = dogfooding.AuditRetentionEntitlementSlug
	SupportTierSlug    = dogfooding.SupportTierEntitlementSlug
	SLAUptimeSlug      = dogfooding.SLAUptimeEntitlementSlug

	UsageHistoryRetentionSlug = dogfooding.UsageHistoryRetentionEntitlementSlug
	BillingSlug               = dogfooding.BillingEntitlementSlug
	VouchersSlug              = dogfooding.VouchersEntitlementSlug
	AddonsSlug                = dogfooding.AddonsEntitlementSlug
	ConnectorStripeSlug       = dogfooding.ConnectorStripeEntitlementSlug
	RemovePoweredBySlug       = dogfooding.RemovePoweredByEntitlementSlug
	ThresholdAlertingSlug     = dogfooding.ThresholdAlertingEntitlementSlug

	FeatureFlagEvaluatedSlug      = dogfooding.FeatureFlagEvaluatedEntitlementSlug
	EntitlementValuesCheckedSlug  = dogfooding.EntitlementValuesCheckedEntitlementSlug
	EntitlementValuesReportedSlug = dogfooding.EntitlementValuesReportedEntitlementSlug
)

// Entitlement is one entry of the vendor's own entitlement catalog.
//
// Every field here is sent to Core, and every one of them is compared against what
// Core holds when bootstrap converges a deployment on the catalog -- see configure.go.
// The presentation fields are the storefront contract: a pricing table renders the
// entitlements marked IsUserFacing, in DisplayOrder, labelled with their units, and
// hides the rest.
type Entitlement struct {
	Name        string
	Slug        string
	GroupSlug   string
	Description string

	// IsConfig marks a term of the contract: a CONFIG entitlement, one JSON object per
	// licence, with no aggregation, no unit and nothing reported against it.
	IsConfig bool

	// IsBoolean marks a capability: a BOOLEAN entitlement a licence grants or not,
	// read rather than reported, with no aggregation and no unit. Every entry that
	// is neither CONFIG nor BOOLEAN is a NUMBER.
	IsBoolean bool

	// Aggregation is how Core folds each report into the stored total, NUMBER only.
	//
	// SUM for every stock counter, because those are decremented: Core's COUNT adds
	// one per report whatever its value, so a -1 on deletion would count as one more
	// creation and the counter would only ever climb. COUNT for the counters nothing
	// ever decrements, where the two agree.
	Aggregation sdk.EntitlementAggregationMethod

	// Monthly makes the counter reset on each UTC calendar month. Immutable once Core
	// holds the row, so changing it means recreating the entitlement.
	Monthly bool

	// WarningThresholdPercent is the share of the cap at which Core fires its
	// early-warning event. Zero disables it.
	WarningThresholdPercent int32

	Icon         string
	UnitSingular string
	UnitPlural   string
	IsUserFacing bool
	DisplayOrder int32
}

var (
	sumAggregation   = sdk.EntitlementAggregationMethod("SUM")
	countAggregation = sdk.EntitlementAggregationMethod("COUNT")
)

// quota declares a commercial axis: a visible stock counter with its unit labels.
func quota(name, slug, description, icon, unitSingular, unitPlural string, warning, displayOrder int32) Entitlement {
	return Entitlement{
		Name:                    name,
		Slug:                    slug,
		GroupSlug:               GroupQuotasSlug,
		Description:             description,
		Aggregation:             sumAggregation,
		WarningThresholdPercent: warning,
		Icon:                    icon,
		UnitSingular:            unitSingular,
		UnitPlural:              unitPlural,
		IsUserFacing:            true,
		DisplayOrder:            displayOrder,
	}
}

// monthly resets a counter on each UTC calendar month.
func monthly(entitlement Entitlement) Entitlement {
	entitlement.Monthly = true

	return entitlement
}

// catalogObject declares a hidden stock counter on something an organization declares.
// No icon and no display order: nothing renders it.
func catalogObject(name, slug, description, unitSingular, unitPlural string) Entitlement {
	return Entitlement{
		Name:         name,
		Slug:         slug,
		GroupSlug:    GroupCatalogObjectsSlug,
		Description:  description,
		Aggregation:  sumAggregation,
		UnitSingular: unitSingular,
		UnitPlural:   unitPlural,
	}
}

// contractTerm declares a CONFIG entitlement: visible, ordered, and carrying no unit,
// because Core rejects unit fields off the NUMBER family.
func contractTerm(name, slug, description, icon string, displayOrder int32) Entitlement {
	return Entitlement{
		Name:         name,
		Slug:         slug,
		GroupSlug:    GroupContractSlug,
		Description:  description,
		IsConfig:     true,
		Icon:         icon,
		IsUserFacing: true,
		DisplayOrder: displayOrder,
	}
}

// capability declares a BOOLEAN entitlement of the contract: a feature a licence
// includes or not, which Core reads off the grant (billing, a paid connector).
func capability(name, slug, description, icon string, displayOrder int32) Entitlement {
	return Entitlement{
		Name:         name,
		Slug:         slug,
		GroupSlug:    GroupContractSlug,
		Description:  description,
		IsBoolean:    true,
		Icon:         icon,
		IsUserFacing: true,
		DisplayOrder: displayOrder,
	}
}

// usageCounter declares a hidden telemetry counter, only ever incremented and reset
// every calendar month.
func usageCounter(name, slug, description, unitSingular, unitPlural string) Entitlement {
	return Entitlement{
		Name:         name,
		Slug:         slug,
		GroupSlug:    GroupPlatformUsageSlug,
		Description:  description,
		Aggregation:  countAggregation,
		Monthly:      true,
		UnitSingular: unitSingular,
		UnitPlural:   unitPlural,
	}
}

var catalog = []Entitlement{
	quota("Managed customers", CustomerSlug,
		"Customers under management. Live stock counter: incremented on creation, decremented on deletion; creation is refused beyond the license allowance.",
		"lucide:users", "customer", "customers", 80, 10),
	quota("Instances", InstanceSlug,
		"Instances across all Customers. Unlimited on every license; counted for monitoring and enforcement consistency.",
		"lucide:server", "instance", "instances", 0, 20),
	quota("Licenses", LicenseSlug,
		"Licenses in the commercial catalog (versions of one license count once). Creation refused beyond the allowance.",
		"lucide:file-text", "license", "licenses", 80, 30),
	// SUM, though it only climbs within a month: an event whose send fails is
	// given back with a -1, which Core's COUNT would count as one more.
	monthly(quota("Webhook events", WebhookSlug,
		"Outbound webhook events published to Svix this calendar month. Counted before each send; usage over the allowance is recorded and warned about, never enforced. A licence granting 0 allows no webhooks at all. Endpoints are not counted.",
		"lucide:webhook", "event", "events", 80, 40)),
	// SUM like every stock counter: Core adds one when sign-in provisions a member
	// and gives it back when the user is deleted.
	quota("Console users", SeatSlug,
		"Human members of the organization: counted when sign-in adds them, released when they are deleted. Unlimited on every license; agents, service accounts and MCP access never consume a seat.",
		"lucide:user", "user", "users", 0, 50),
	// SUM, and set rather than incremented: Core sets the counter to the number of
	// accounts the organization holds whenever it creates or deletes one.
	quota("Service accounts", ServiceAccountSlug,
		"Service accounts in the organization. Set to the number held whenever one is created or deleted; creation is refused beyond the license allowance, and a deletion gives the place back.",
		"lucide:bot", "service account", "service accounts", 80, 60),
	// Set to the number of active connectors on every activation and deactivation.
	quota("Active connectors", ConnectorSlug,
		"Connectors the organization has active (Stripe, Attio). Set to the number active on each activation and deactivation; an activation is refused beyond the license allowance. Stripe also needs the Stripe connector capability.",
		"lucide:plug", "connector", "connectors", 80, 70),
	// Monthly, and sold per month like the webhook events. Declared so that
	// licences carry the allowance; Core reports nothing against it yet.
	monthly(quota("Metering events", MeteringEventSlug,
		"Metering events sent this calendar month. Declared for the license allowance: nothing reports against it yet, and metering is never refused.",
		"lucide:gauge", "event", "events", 80, 80)),

	catalogObject("Entitlements", EntitlementSlug, "Entitlements declared in the catalog.", "entitlement", "entitlements"),
	catalogObject("License grants", LicenseEntitlementSlug, "Entitlement values granted on licenses.", "grant", "grants"),
	catalogObject("Entitlement groups", EntitlementGroupSlug, "Presentation groups of the entitlement catalog.", "group", "groups"),
	catalogObject("Feature flags", FeatureFlagSlug, "Feature flags declared.", "flag", "flags"),
	catalogObject("Components", ComponentSlug, "Components declared.", "component", "components"),
	catalogObject("Releases", ReleaseSlug, "Releases declared.", "release", "releases"),
	catalogObject("Deployment zones", DeploymentZoneSlug, "Deployment zones declared.", "zone", "zones"),

	contractTerm("Audit retention", AuditRetentionSlug,
		"How long audit trail entries are kept, in days. Declarative: enforced by the retention job, not by the entitlement engine.",
		"lucide:history", 10),
	contractTerm("Support tier", SupportTierSlug, "Support channel and hours attached to the license.", "lucide:life-buoy", 20),
	contractTerm("Uptime SLA", SLAUptimeSlug, "Availability commitment attached to the license.", "lucide:activity", 30),
	contractTerm("Usage history retention", UsageHistoryRetentionSlug,
		"How many months of usage history the organization keeps, as {\"months\": N}. Reads and exports before that window are refused.",
		"lucide:calendar-clock", 40),
	capability("Billing", BillingSlug,
		"Licence prices, subscriptions, invoices and the public checkout. Without it every billing route answers 403 Billing.NotEntitled.",
		"lucide:receipt", 50),
	capability("Vouchers", VouchersSlug,
		"Whether the organization may create vouchers and make new redemptions. Existing redemptions are preserved when the capability is removed.",
		"lucide:ticket", 55),
	capability("Add-ons", AddonsSlug,
		"Whether the organization may create add-ons and make new attachments. Existing attachments are preserved when the capability is removed.",
		"lucide:package-plus", 56),
	capability("Stripe connector", ConnectorStripeSlug,
		"Whether the organization may activate the Stripe connector, to collect its invoices through its own Stripe account.",
		"lucide:credit-card", 60),
	capability("Remove Powered by Kaiten", RemovePoweredBySlug,
		"Whether the organization's storefront and customer portal may hide the \"Powered by Kaiten\" badge. Read by the public surface as branding.poweredByRemovable.",
		"lucide:badge-check", 70),
	capability("Threshold alerting", ThresholdAlertingSlug,
		"Whether the organization's members are notified in the console when an instance nears, reaches or exceeds an entitlement limit. The events and their webhooks are sent either way.",
		"lucide:bell-ring", 75),

	usageCounter("Flag evaluations", FeatureFlagEvaluatedSlug,
		"Flag evaluations served to the organization's SDKs and OFREP clients this calendar month. Proof that their application calls Kaiten.",
		"evaluation", "evaluations"),
	usageCounter("Entitlement checks", EntitlementValuesCheckedSlug,
		"Entitlement value reads (checks) performed by the organization's applications this calendar month.",
		"check", "checks"),
	usageCounter("Usage reports", EntitlementValuesReportedSlug,
		"Usage reports received from the organization's applications this calendar month. Proof that their metering is wired.",
		"report", "reports"),
}

// Catalog returns the vendor's entitlement catalog, in display order within each
// group: the quotas, the catalog objects, the contract terms and the platform usage
// counters.
func Catalog() []Entitlement {
	return append([]Entitlement(nil), catalog...)
}
