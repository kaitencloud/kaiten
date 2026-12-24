package seed

import (
	"context"
	"fmt"

	sdk "github.com/kaitencloud/sdk-go"
)

// NewSDKCore keeps the public SDK as the transport for a split deployment.
// client must forward the per-operation principal, as kaitenclient.New does.
func NewSDKCore(client *sdk.Client) Core {
	a := sdkSeed{client}
	return Core{
		BillingCapabilities:         client.Billing.Capabilities,
		CreateServiceAccount:        client.ServiceAccounts.Create,
		GetServiceAccount:           client.ServiceAccounts.Get,
		ListServiceAccountTokens:    client.ServiceAccounts.ListTokens,
		CreateServiceAccountToken:   client.ServiceAccounts.CreateToken,
		RevokeServiceAccountToken:   client.ServiceAccounts.DeleteToken,
		CreateEntitlementGroup:      discard1(client.EntitlementGroups.Create),
		DeleteEntitlementGroup:      client.EntitlementGroups.Delete,
		CreateEntitlement:           discard1(client.Entitlements.Create),
		UpdateEntitlement:           client.Entitlements.Update,
		DeleteEntitlement:           client.Entitlements.Delete,
		CreateLicense:               client.Licenses.Create,
		ArchiveLicense:              discard1(client.Licenses.Archive),
		DeleteLicense:               client.Licenses.Delete,
		AssociateLicenseEntitlement: a.associateEntitlement,
		UnassignLicenseEntitlement:  client.Licenses.DeleteEntitlement,
		GetLicenseFamily: func(ctx context.Context, slug string) (sdk.LicenseFamilyView, error) {
			return client.LicenseFamilies.Get(ctx, slug, nil)
		},
		UpdateLicenseFamily: discard2(client.LicenseFamilies.Update),
		CreateLicensePrice:  discard2(client.Billing.LicensePrices.Create),
		ListLicensePrices: func(ctx context.Context, slug string) ([]sdk.Price, error) {
			return client.Billing.LicensePrices.List(ctx, slug, nil)
		},
		DeprecateLicensePrice:    discard2(client.Billing.LicensePrices.Deprecate),
		CreateAddon:              discard1(client.Billing.Addons.Create),
		DeleteAddon:              client.Billing.Addons.Delete,
		CreateAddonPrice:         discard2(client.Billing.Addons.CreatePrice),
		AssignAddonEntitlement:   discard2(client.Billing.Addons.AssignEntitlement),
		ListAddonEntitlements:    client.Billing.Addons.ListEntitlements,
		UnassignAddonEntitlement: client.Billing.Addons.UnassignEntitlement,
		SetAddonCompatibility:    client.Billing.Addons.SetCompatibility,
		UpdateAddonFamily:        discard2(client.Billing.Addons.UpdateFamily),
		CreateVoucher:            client.Billing.Vouchers.Create,
		LookupVoucher:            client.Billing.Vouchers.Lookup,
		PublishVoucher:           discard1(client.Billing.Vouchers.Publish),
		ArchiveVoucher:           discard1(client.Billing.Vouchers.Archive),
		DeleteVoucher:            client.Billing.Vouchers.Delete,
		CreateComponent:          client.Components.Create,
		DeleteComponent:          client.Components.Delete,
		CreateRelease:            client.Releases.Create,
		DeleteRelease:            client.Releases.Delete,
		CreateMetadataField:      client.MetadataFields.Create,
		UpdateMetadataField:      client.MetadataFields.Update,
		ListMetadataFields:       client.MetadataFields.List,
		ArchiveMetadataField:     discard1(client.MetadataFields.Archive),
		CreateDeploymentZone:     client.DeploymentZones.Create,
		UpdateDeploymentZone:     client.DeploymentZones.Update,
		DeleteDeploymentZone:     client.DeploymentZones.Delete,
		CreateCustomer:           client.Customers.Create,
		DeleteCustomer:           client.Customers.Delete,
		CreateInstance:           discard1(client.Instances.Create),
		UpdateInstanceStatus:     client.Instances.UpdateStatus,
		DeleteInstance:           client.Instances.Delete,
		ReportUsage:              discard3(client.Instances.ReportEntitlementUsageMetric),
		CreateFeatureFlag:        a.createFeatureFlag,
		UpdateFeatureFlag:        a.updateFeatureFlag,
		DeleteFeatureFlag:        client.FeatureFlags.Delete,
		ListExisting:             a.listExisting,
	}
}

type sdkSeed struct{ *sdk.Client }

func (a sdkSeed) associateEntitlement(ctx context.Context, license, entitlement string, grant GrantValue, overage *int32) error {
	value, err := sdkGrantValue(grant)
	if err != nil {
		return err
	}
	var opts []sdk.LicenseEntitlementOption
	if overage != nil {
		opts = append(opts, sdk.WithOveragePercent(*overage))
	}
	return a.Licenses.AssociateEntitlement(ctx, license, entitlement, value, opts...)
}

func sdkGrantValue(grant GrantValue) (sdk.LicenseEntitlementValue, error) {
	switch {
	case grant.Number != nil:
		return sdk.NumberLicenseValue(*grant.Number)
	case grant.Boolean != nil:
		return sdk.BooleanLicenseValue(*grant.Boolean)
	case grant.Config != nil:
		return sdk.ConfigLicenseValue(grant.Config)
	default:
		return sdk.LicenseEntitlementValue{}, fmt.Errorf("missing demo entitlement value")
	}
}

func (a sdkSeed) createFeatureFlag(ctx context.Context, flag Flag) error {
	input, err := sdkFeatureFlag(flag)
	if err != nil {
		return err
	}
	_, err = a.FeatureFlags.Create(ctx, input)
	return err
}

func (a sdkSeed) updateFeatureFlag(ctx context.Context, slug string, flag Flag) error {
	input, err := sdkFeatureFlag(flag)
	if err != nil {
		return err
	}
	return a.FeatureFlags.Update(ctx, slug, input)
}

func sdkFeatureFlag(flag Flag) (sdk.FeatureFlag, error) {
	def, err := sdk.BasicDefaultVariant(flag.DefaultVariant)
	if err != nil {
		return sdk.FeatureFlag{}, err
	}
	targetings := make(sdk.Targetings, 0, len(flag.Targetings))
	for _, t := range flag.Targetings {
		var item sdk.TargetingsItem
		if t.Distribution == nil {
			item, err = sdk.BasicVariantTargeting(t.Name, t.Rule, t.Variant)
		} else {
			err = item.FromRolloutPercentageTargeting(sdk.RolloutPercentageTargeting{
				Name: t.Name, Rule: t.Rule, Type: "rollout_percentage", Distribution: t.Distribution,
			})
		}
		if err != nil {
			return sdk.FeatureFlag{}, err
		}
		targetings = append(targetings, item)
	}
	return sdk.FeatureFlag{
		Name: flag.Name, Slug: &flag.Slug, Type: flag.Type, Description: flag.Description,
		Enabled: flag.Enabled, EventName: flag.EventName, DefaultVariant: def,
		Variants: &flag.Variants, Targetings: &targetings, Metadata: flag.Metadata,
	}, nil
}

func (a sdkSeed) listExisting(ctx context.Context, kind EntityKind) ([]string, error) {
	switch kind {
	case KindInstance:
		return refsOf(func(v sdk.Instance) *string { return v.Slug })(a.Instances.List(ctx, nil))
	case KindCustomer:
		return refsOf(func(v sdk.Customer) *string { return v.Slug })(a.Customers.List(ctx))
	case KindVoucher:
		return refsOf(func(v sdk.Voucher) *string { return v.Id })(a.Billing.Vouchers.List(ctx, nil))
	case KindAddon:
		return refsOf(func(v sdk.Addon) *string { return &v.Slug })(a.Billing.Addons.List(ctx, nil))
	case KindLicense:
		return refsOf(func(v sdk.License) *string { return v.Slug })(a.Licenses.List(ctx))
	case KindEntitlement:
		return refsOf(func(v sdk.Entitlement) *string { return v.Slug })(a.Entitlements.List(ctx))
	case KindEntitlementGroup:
		return refsOf(func(v sdk.EntitlementGroup) *string { return v.Slug })(a.EntitlementGroups.List(ctx))
	case KindDeploymentZone:
		return refsOf(func(v sdk.DeploymentZone) *string { return v.Slug })(a.DeploymentZones.List(ctx))
	case KindRelease:
		return refsOf(func(v sdk.Release) *string { return v.Slug })(a.Releases.List(ctx))
	case KindComponent:
		return refsOf(func(v sdk.Component) *string { return v.Slug })(a.Components.List(ctx))
	case KindFeatureFlag:
		return refsOf(func(v sdk.FeatureFlag) *string { return v.Slug })(a.FeatureFlags.List(ctx))
	default:
		return nil, fmt.Errorf("unknown demo entity kind %q", kind)
	}
}

// refsOf turns a list call's two results into the references of its items.
func refsOf[T any](ref func(T) *string) func([]T, error) ([]string, error) {
	return func(items []T, err error) ([]string, error) {
		if err != nil {
			return nil, err
		}
		refs := make([]string, len(items))
		for i, item := range items {
			refs[i] = deref(ref(item))
		}
		return refs, nil
	}
}

func discard1[A, R any](fn func(context.Context, A) (R, error)) func(context.Context, A) error {
	return func(ctx context.Context, a A) error { _, err := fn(ctx, a); return err }
}

func discard2[A, B, R any](fn func(context.Context, A, B) (R, error)) func(context.Context, A, B) error {
	return func(ctx context.Context, a A, b B) error { _, err := fn(ctx, a, b); return err }
}

func discard3[A, B, C, R any](fn func(context.Context, A, B, C) (R, error)) func(context.Context, A, B, C) error {
	return func(ctx context.Context, a A, b B, c C) error { _, err := fn(ctx, a, b, c); return err }
}
