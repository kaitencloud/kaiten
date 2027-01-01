package seed

import (
	"context"

	sdk "github.com/kaitencloud/sdk-go"
)

// Core is the demo's seed/reset port. Each operation uses the credential on
// its context; Seed switches that credential to Ops Team only after minting
// its token. Reset uses the original context for every operation.
// SDK types are reused for DTOs, not for dispatch. Read results need only
// carry the fields consumed by Seed and Reset.
type Core struct {
	BillingCapabilities         func(context.Context) (sdk.BillingCapabilities, error)
	CreateServiceAccount        func(context.Context, sdk.ServiceAccountInput) (sdk.ServiceAccount, error)
	GetServiceAccount           func(context.Context, string) (sdk.ServiceAccount, error)
	ListServiceAccountTokens    func(context.Context, string) ([]sdk.Token, error)
	CreateServiceAccountToken   func(context.Context, string, sdk.TokenInput) (sdk.PlainToken, error)
	RevokeServiceAccountToken   func(context.Context, string, string) error
	CreateEntitlementGroup      func(context.Context, sdk.EntitlementGroupInput) error
	DeleteEntitlementGroup      func(context.Context, string) error
	CreateEntitlement           func(context.Context, sdk.EntitlementInput) error
	UpdateEntitlement           func(context.Context, string, sdk.EntitlementInput) error
	DeleteEntitlement           func(context.Context, string) error
	CreateLicense               func(context.Context, sdk.LicenseInput) (sdk.License, error)
	ArchiveLicense              func(context.Context, string) error
	DeleteLicense               func(context.Context, string) error
	AssociateLicenseEntitlement func(context.Context, string, string, GrantValue, *int32) error
	UnassignLicenseEntitlement  func(context.Context, string, string) error
	GetLicenseFamily            func(context.Context, string) (sdk.LicenseFamilyView, error)
	UpdateLicenseFamily         func(context.Context, string, sdk.LicenseFamilyUpdate) error
	CreateLicensePrice          func(context.Context, string, sdk.NewLicensePrice) error
	ListLicensePrices           func(context.Context, string) ([]sdk.Price, error)
	DeprecateLicensePrice       func(context.Context, string, string) error
	CreateAddon                 func(context.Context, sdk.NewAddon) error
	DeleteAddon                 func(context.Context, string) error
	CreateAddonPrice            func(context.Context, string, sdk.NewAddonPrice) error
	AssignAddonEntitlement      func(context.Context, string, sdk.NewAddonGrant) error
	ListAddonEntitlements       func(context.Context, string) ([]sdk.AddonEntitlement, error)
	UnassignAddonEntitlement    func(context.Context, string, string) error
	SetAddonCompatibility       func(context.Context, string, string) error
	UpdateAddonFamily           func(context.Context, string, sdk.AddonFamilyVisibility) error
	CreateVoucher               func(context.Context, sdk.VoucherDraft) (sdk.Voucher, error)
	LookupVoucher               func(context.Context, sdk.VoucherCode) (sdk.Voucher, error)
	PublishVoucher              func(context.Context, string) error
	ArchiveVoucher              func(context.Context, string) error
	DeleteVoucher               func(context.Context, string) error
	CreateComponent             func(context.Context, sdk.ComponentInput) (sdk.Component, error)
	DeleteComponent             func(context.Context, string) error
	CreateRelease               func(context.Context, sdk.ReleaseInput) (sdk.Release, error)
	DeleteRelease               func(context.Context, string) error
	CreateMetadataField         func(context.Context, sdk.MetadataFieldInput) (sdk.MetadataField, error)
	UpdateMetadataField         func(context.Context, string, sdk.MetadataFieldUpdateInput) (sdk.MetadataField, error)
	ListMetadataFields          func(context.Context, sdk.MetadataFieldResourceType) ([]sdk.MetadataField, error)
	ArchiveMetadataField        func(context.Context, string) error
	CreateDeploymentZone        func(context.Context, sdk.DeploymentZoneInput) (sdk.DeploymentZone, error)
	UpdateDeploymentZone        func(context.Context, string, sdk.DeploymentZoneInput) error
	DeleteDeploymentZone        func(context.Context, string) error
	CreateCustomer              func(context.Context, sdk.CustomerInput) (sdk.Customer, error)
	DeleteCustomer              func(context.Context, string) error
	CreateInstance              func(context.Context, sdk.InstanceInput) error
	UpdateInstanceStatus        func(context.Context, string, sdk.InstanceStatus) error
	DeleteInstance              func(context.Context, string) error
	ReportUsage                 func(context.Context, string, string, sdk.UsageReportInput) error
	CreateFeatureFlag           func(context.Context, Flag) error
	UpdateFeatureFlag           func(context.Context, string, Flag) error
	DeleteFeatureFlag           func(context.Context, string) error

	// ListExisting lists all that the organization holds of one kind, archived
	// and retired included, each by the reference Entities records.
	ListExisting func(context.Context, EntityKind) ([]string, error)

	// UpdateLicenseEntitlementNotes writes the License matrix's notes on one
	// version. No SDK maps it (the matrix is the console's), so the SDK-backed
	// port leaves it nil and Seed writes no note through that port.
	UpdateLicenseEntitlementNotes func(context.Context, string, []CellNote) error

	// CreateShapedEntitlement and UpdateShapedEntitlement write an entitlement
	// sdk.EntitlementInput cannot describe: a combined one, or one that counts
	// per resource (EntitlementShape). The pinned SDK carries neither, so the
	// SDK-backed port leaves both nil, and Seed creates no such entitlement
	// through that port rather than a plain NUMBER in its place.
	CreateShapedEntitlement func(context.Context, sdk.EntitlementInput, EntitlementShape) error
	UpdateShapedEntitlement func(context.Context, string, sdk.EntitlementInput, EntitlementShape) error

	// ReportResourceUsage reports usage for one resource of an entitlement
	// that counts per resource: instance, entitlement, then resource key. Nil
	// in the SDK-backed port, for the same reason.
	ReportResourceUsage func(context.Context, string, string, string, sdk.UsageReportInput) error
}

// EntitlementShape is what an entitlement is beyond sdk.EntitlementInput.
// Sources makes it combined (usageSource COMBINED_USAGE): its usage is the
// weighted sum of theirs, computed when read. PerResource makes it count per
// resource (limitScope RESOURCE). The zero value is a plain entitlement, which
// CreateEntitlement writes.
type EntitlementShape struct {
	Sources     []EntitlementSource
	PerResource bool
}

// Plain reports whether the shape is the zero one: an entitlement the SDK
// types describe on their own.
func (s EntitlementShape) Plain() bool { return len(s.Sources) == 0 && !s.PerResource }

// EntitlementSource is one source of a combined entitlement and its weight,
// an exact decimal.
type EntitlementSource struct {
	EntitlementSlug string
	Weight          string
}

// CellNote is one entry of a License matrix note write: the text on one
// cell of a version, and whether the cell is still to decide. No SDK type
// carries it, the operation being the console's.
type CellNote struct {
	EntitlementSlug string
	Note            string
	ToDecide        bool
}

// GrantValue is one of Number, Boolean or Config, before SDK union encoding.
type GrantValue struct {
	Number  *float64
	Boolean *bool
	Config  map[string]any
}

// Flag is the subset of feature-flag configuration used by the demo.
// Its default is always a simple variant, and its rules are basic or percentage.
type Flag struct {
	Name, Slug, EventName string
	Type                  sdk.FeatureFlagType
	Description           *string
	Enabled               bool
	Variants              []sdk.Variant
	Targetings            []FlagTargeting
	DefaultVariant        string
	Metadata              map[string]any
}

type FlagTargeting struct {
	Name, Rule, Variant string
	Distribution        map[string]int64
}
