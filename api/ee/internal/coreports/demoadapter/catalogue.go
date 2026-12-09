package demoadapter

import (
	"context"

	sdk "github.com/kaitencloud/sdk-go"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/seed"
	"github.com/kaitencloud/kaiten/api/internal/kaiten"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/createentitlement"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/createentitlementgroup"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/period"
	entitlementschema "github.com/kaitencloud/kaiten/api/internal/modules/entitlements/schema"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/updateentitlement"
	entitlementvalue "github.com/kaitencloud/kaiten/api/internal/modules/entitlements/value"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/associateentitlementwithlicense"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/createlicense"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/getlicensefamily"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/prices"
	licenseschema "github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/updatelicenseentitlementnotes"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/updatelicensefamily"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

func (a adapter) createEntitlementGroup(ctx context.Context, in sdk.EntitlementGroupInput) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		_, err := k.Entitlements().CreateGroup(ctx, cl, &createentitlementgroup.Command{Name: in.Name, Slug: in.Slug, Description: in.Description})
		return err
	})
}

func entitlementFields(in sdk.EntitlementInput) updateentitlement.Command {
	return updateentitlement.Command{
		Name: in.Name, Description: in.Description,
		Type: (*entitlementschema.Type)(in.Type), AggregationMethod: (*entitlementschema.AggregationMethod)(in.AggregationMethod),
		ResetPeriod: (*period.ResetPeriod)(in.ResetPeriod), ResetAnchor: (*period.ResetAnchor)(in.ResetAnchor),
		GroupSlugs: in.GroupSlugs, Icon: in.Icon, UnitSingular: in.UnitSingular, UnitPlural: in.UnitPlural,
		SaleUnitSingular: in.SaleUnitSingular, SaleUnitPlural: in.SaleUnitPlural, SaleUnitFactor: in.SaleUnitFactor,
		UserFacing: in.UserFacing, DisplayOrder: in.DisplayOrder, WarningThresholdPercent: in.WarningThresholdPercent,
	}
}

func (a adapter) createEntitlement(ctx context.Context, in sdk.EntitlementInput) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		fields := entitlementFields(in)
		_, err := k.Entitlements().Create(ctx, cl, &createentitlement.Command{
			Name: fields.Name, Description: fields.Description, Slug: in.Slug,
			Type: deref(fields.Type), AggregationMethod: fields.AggregationMethod,
			ResetPeriod: fields.ResetPeriod, ResetAnchor: fields.ResetAnchor,
			GroupSlugs: fields.GroupSlugs, Icon: fields.Icon, UnitSingular: fields.UnitSingular, UnitPlural: fields.UnitPlural,
			SaleUnitSingular: fields.SaleUnitSingular, SaleUnitPlural: fields.SaleUnitPlural, SaleUnitFactor: fields.SaleUnitFactor,
			UserFacing: fields.UserFacing, DisplayOrder: fields.DisplayOrder, WarningThresholdPercent: fields.WarningThresholdPercent,
		})
		return err
	})
}

func (a adapter) updateEntitlement(ctx context.Context, slug string, in sdk.EntitlementInput) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		// The demo only updates a taken-over resource in place; its slug is not a command field.
		cmd := entitlementFields(in)
		return k.Entitlements().Update(ctx, cl, slug, &cmd)
	})
}

// shapedFields is what an EntitlementShape adds to an entitlement's fields:
// combined with its sources, or counting per resource.
func shapedFields(shape seed.EntitlementShape) (*entitlementschema.UsageSource, []entitlementschema.EntitlementSource, *entitlementschema.LimitScope) {
	var usageSource *entitlementschema.UsageSource
	var sources []entitlementschema.EntitlementSource
	if len(shape.Sources) > 0 {
		usageSource = new(entitlementschema.CombinedUsage)
		sources = make([]entitlementschema.EntitlementSource, len(shape.Sources))
		for i, source := range shape.Sources {
			sources[i] = entitlementschema.EntitlementSource{EntitlementSlug: source.EntitlementSlug, Weight: source.Weight}
		}
	}
	var limitScope *entitlementschema.LimitScope
	if shape.PerResource {
		limitScope = new(entitlementschema.LimitScopeResource)
	}
	return usageSource, sources, limitScope
}

func (a adapter) createShapedEntitlement(ctx context.Context, in sdk.EntitlementInput, shape seed.EntitlementShape) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		fields := entitlementFields(in)
		usageSource, sources, limitScope := shapedFields(shape)
		_, err := k.Entitlements().Create(ctx, cl, &createentitlement.Command{
			Name: fields.Name, Description: fields.Description, Slug: in.Slug,
			Type: deref(fields.Type), AggregationMethod: fields.AggregationMethod,
			UsageSource: usageSource, Sources: sources, LimitScope: limitScope,
			ResetPeriod: fields.ResetPeriod, ResetAnchor: fields.ResetAnchor,
			GroupSlugs: fields.GroupSlugs, Icon: fields.Icon, UnitSingular: fields.UnitSingular, UnitPlural: fields.UnitPlural,
			SaleUnitSingular: fields.SaleUnitSingular, SaleUnitPlural: fields.SaleUnitPlural, SaleUnitFactor: fields.SaleUnitFactor,
			UserFacing: fields.UserFacing, DisplayOrder: fields.DisplayOrder, WarningThresholdPercent: fields.WarningThresholdPercent,
		})
		return err
	})
}

func (a adapter) updateShapedEntitlement(ctx context.Context, slug string, in sdk.EntitlementInput, shape seed.EntitlementShape) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		cmd := entitlementFields(in)
		cmd.UsageSource, cmd.Sources, cmd.LimitScope = shapedFields(shape)
		return k.Entitlements().Update(ctx, cl, slug, &cmd)
	})
}

func (a adapter) createLicense(ctx context.Context, in sdk.LicenseInput) (sdk.License, error) {
	return invoke(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) (sdk.License, error) {
		familyID, err := parseOptionalID(in.FamilyID)
		if err != nil {
			return sdk.License{}, err
		}
		l, err := k.Licenses().Create(ctx, cl, &createlicense.Command{
			Name: in.Name, Description: in.Description, Type: licenseschema.Type(in.Type),
			Slug: in.Slug, FamilySlug: in.FamilySlug, FamilyID: familyID, VersionName: in.VersionName, IsDefault: in.IsDefault,
			LifecycleState: licenseschema.LifecycleState(deref(in.LifecycleState)), PricingType: licenseschema.PricingType(deref(in.PricingType)),
			TrialPeriodDays: in.TrialPeriodDays, RequiresPaymentMethod: deref(in.RequiresPaymentMethod), SelfServeCtaURL: in.SelfServeCtaURL,
		})
		if err != nil {
			return sdk.License{}, err
		}
		return sdk.License{Id: new(l.ID.String()), Slug: &l.Slug}, nil
	})
}

func (a adapter) archiveLicense(ctx context.Context, slug string) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		_, err := k.Licenses().Archive(ctx, cl, slug)
		return err
	})
}

func (a adapter) getLicenseFamily(ctx context.Context, slug string) (sdk.LicenseFamilyView, error) {
	return invoke(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) (sdk.LicenseFamilyView, error) {
		family, err := k.Licenses().GetFamily(ctx, cl, slug, &getlicensefamily.Query{})
		if err != nil {
			return sdk.LicenseFamilyView{}, err
		}
		var out sdk.LicenseFamilyView
		if l := family.CurrentVersion; l != nil {
			out.CurrentVersion = &sdk.License{Id: new(l.ID.String()), Slug: &l.Slug}
		}
		return out, nil
	})
}

func (a adapter) updateLicenseFamily(ctx context.Context, slug string, in sdk.LicenseFamilyUpdate) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		_, err := k.Licenses().UpdateFamily(ctx, cl, slug, updatelicensefamily.Command{
			IsPublic: in.IsPublic, FallbackLicenseFamilySlug: in.FallbackLicenseFamilySlug,
			TrialEndWithoutPaymentMethod: stringPtr(in.TrialEndWithoutPaymentMethod), TrialReminderDays: in.TrialReminderDays,
		})
		return err
	})
}

func (a adapter) associateLicenseEntitlement(ctx context.Context, license, entitlement string, grant seed.GrantValue, overage *int32) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		var value entitlementvalue.EntitlementJSONValue
		switch {
		case grant.Number != nil:
			value = entitlementvalue.EntitlementJSONValue{Type: entitlementvalue.TypeNumber, Value: *grant.Number}
		case grant.Boolean != nil:
			value = entitlementvalue.EntitlementJSONValue{Type: entitlementvalue.TypeBoolean, Value: *grant.Boolean}
		case grant.Config != nil:
			value = entitlementvalue.EntitlementJSONValue{Type: entitlementvalue.TypeObject, Value: grant.Config}
		default:
			return apierrors.Validation("Demo.MissingGrantValue", "missing demo entitlement value")
		}
		return k.Licenses().AssociateEntitlement(ctx, cl, license, &associateentitlementwithlicense.Command{
			EntitlementSlug: entitlement, Value: map[string]any{"type": value.Type, "value": value.Value}, LimitCapExceededOveragePercent: overage,
		})
	})
}

func (a adapter) unassignLicenseEntitlement(ctx context.Context, license, entitlement string) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		return k.Licenses().DeleteEntitlement(ctx, cl, license, entitlement)
	})
}

func (a adapter) updateLicenseEntitlementNotes(ctx context.Context, license string, notes []seed.CellNote) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		_, err := k.Licenses().UpdateEntitlementNotes(ctx, cl, license, noteCommand(notes))
		return err
	})
}

func noteCommand(notes []seed.CellNote) *updatelicenseentitlementnotes.Command {
	entries := make([]licenseschema.LicenseEntitlementNoteEntry, len(notes))
	for i, n := range notes {
		entries[i] = licenseschema.LicenseEntitlementNoteEntry{EntitlementSlug: n.EntitlementSlug, Note: n.Note, ToDecide: n.ToDecide}
	}
	return &updatelicenseentitlementnotes.Command{Entries: entries}
}

func (a adapter) createLicensePrice(ctx context.Context, license string, in sdk.NewLicensePrice) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		_, err := k.Licenses().CreatePrice(ctx, cl, license, prices.Draft{
			BillingModel: string(in.BillingModel), BillingTiming: string(deref(in.BillingTiming)), BillingPeriod: stringPtr(in.BillingPeriod),
			Currency: in.Currency, UnitAmountDecimal: in.UnitAmountDecimal, MeteredEntitlementSlug: deref(in.MeteredEntitlementSlug),
			DisplayLabel: in.DisplayLabel, DisplayOrder: deref(in.DisplayOrder), IsDefault: deref(in.IsDefault),
		})
		return err
	})
}

func (a adapter) listLicensePrices(ctx context.Context, license string) ([]sdk.Price, error) {
	return invoke(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) ([]sdk.Price, error) {
		rows, err := k.Licenses().ListPrices(ctx, cl, license, "", "")
		if err != nil {
			return nil, err
		}
		out := make([]sdk.Price, 0, len(rows))
		for _, p := range rows {
			price := sdk.Price{Id: new(p.ID.String()), Status: sdk.PriceStatus(p.Status)}
			if p.Metered != nil {
				price.Metered = &sdk.PriceMeter{EntitlementSlug: p.Metered.EntitlementSlug}
			}
			out = append(out, price)
		}
		return out, nil
	})
}

func (a adapter) deprecateLicensePrice(ctx context.Context, license, price string) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		id, err := parseID(price)
		if err != nil {
			return err
		}
		_, err = k.Licenses().DeprecatePrice(ctx, cl, license, id)
		return err
	})
}

func (a adapter) deleteEntitlementGroup(ctx context.Context, slug string) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		return k.Entitlements().DeleteGroup(ctx, cl, slug)
	})
}

func (a adapter) deleteEntitlement(ctx context.Context, slug string) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		return k.Entitlements().Delete(ctx, cl, slug)
	})
}

func (a adapter) deleteLicense(ctx context.Context, slug string) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		return k.Licenses().Delete(ctx, cl, slug)
	})
}
