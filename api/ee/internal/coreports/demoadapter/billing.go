package demoadapter

import (
	"context"

	"github.com/google/uuid"

	sdk "github.com/kaitencloud/sdk-go"

	"github.com/kaitencloud/kaiten/api/internal/kaiten"
	"github.com/kaitencloud/kaiten/api/internal/modules/addons/assignaddonentitlement"
	addoncatalogue "github.com/kaitencloud/kaiten/api/internal/modules/addons/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/modules/addons/createaddon"
	"github.com/kaitencloud/kaiten/api/internal/modules/addons/createaddonprice"
	"github.com/kaitencloud/kaiten/api/internal/modules/addons/updateaddonfamily"
	vouchercatalogue "github.com/kaitencloud/kaiten/api/internal/modules/vouchers/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
)

func (a adapter) createAddon(ctx context.Context, in sdk.NewAddon) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		familyID, err := parseOptionalID(in.FamilyId)
		if err != nil {
			return err
		}
		_, err = k.Addons().CreateAddon(ctx, cl, createaddon.NewAddon{
			Name: in.Name, Slug: in.Slug, Description: in.Description, FamilyID: familyID, FamilySlug: in.FamilySlug,
			VersionName: in.VersionName, LifecycleState: string(deref(in.LifecycleState)), IsDefault: deref(in.IsDefault),
			PricingType: string(in.PricingType), MaxQuantity: in.MaxQuantity, IncreaseBilling: in.IncreaseBilling,
		})
		return err
	})
}

func (a adapter) createAddonPrice(ctx context.Context, addon string, in sdk.NewAddonPrice) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		_, err := k.Addons().CreatePrice(ctx, cl, addon, createaddonprice.NewAddonPrice{
			BillingModel: string(in.BillingModel), BillingTiming: string(deref(in.BillingTiming)), BillingPeriod: stringPtr(in.BillingPeriod),
			Currency: in.Currency, UnitAmountDecimal: in.UnitAmountDecimal, MeteredEntitlementSlug: deref(in.MeteredEntitlementSlug),
			DisplayLabel: in.DisplayLabel, DisplayOrder: deref(in.DisplayOrder), IsDefault: deref(in.IsDefault),
		})
		return err
	})
}

func (a adapter) assignAddonEntitlement(ctx context.Context, addon string, in sdk.NewAddonGrant) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		_, err := k.Addons().AssignEntitlement(ctx, cl, addon, assignaddonentitlement.NewAddonGrant{
			EntitlementSlug: in.EntitlementSlug,
			AddonGrant: addoncatalogue.AddonGrant{
				Value: in.Value, OverrideBehavior: string(deref(in.OverrideBehavior)), LimitCapExceededOveragePercent: in.LimitCapExceededOveragePercent,
			},
		})
		return err
	})
}

func (a adapter) listAddonEntitlements(ctx context.Context, addon string) ([]sdk.AddonEntitlement, error) {
	return invoke(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) ([]sdk.AddonEntitlement, error) {
		grants, err := k.Addons().ListEntitlements(ctx, cl, addon)
		if err != nil {
			return nil, err
		}
		out := make([]sdk.AddonEntitlement, 0, len(grants))
		for _, g := range grants {
			out = append(out, sdk.AddonEntitlement{EntitlementSlug: g.EntitlementSlug})
		}
		return out, nil
	})
}

func (a adapter) unassignAddonEntitlement(ctx context.Context, addon, entitlement string) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		return k.Addons().UnassignEntitlement(ctx, cl, addon, entitlement)
	})
}

func (a adapter) setAddonCompatibility(ctx context.Context, addon, family string) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		return k.Addons().SetCompatibility(ctx, cl, addon, family)
	})
}

func (a adapter) updateAddonFamily(ctx context.Context, family string, in sdk.AddonFamilyVisibility) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		_, err := k.Addons().UpdateFamily(ctx, cl, family, updateaddonfamily.Command{IsPublic: in.IsPublic, IncreaseBilling: in.IncreaseBilling})
		return err
	})
}

func voucherDraft(in sdk.VoucherDraft) (vouchercatalogue.VoucherDraft, error) {
	out := vouchercatalogue.VoucherDraft{
		Code: in.Code, Name: in.Name, Description: in.Description, VoucherType: string(in.VoucherType), Duration: string(in.Duration),
		DurationInPeriods: in.DurationInPeriods, MaxRedemptions: in.MaxRedemptions, StartsAt: in.StartsAt, ExpiresAt: in.ExpiresAt,
		PriceDiscountType: stringPtr(in.PriceDiscountType), PriceDiscountValue: in.PriceDiscountValue, Currency: in.Currency,
		PriceAppliesTo: stringPtr(in.PriceAppliesTo), RestrictedCustomerSlug: in.RestrictedCustomerSlug,
	}
	for _, ids := range []struct {
		in   *[]string
		dest *[]uuid.UUID
	}{
		{in.ApplicableLicenseIds, &out.ApplicableLicenseIDs}, {in.ApplicableAddonIds, &out.ApplicableAddonIDs},
		{in.ApplicableLicensePriceIds, &out.ApplicableLicensePriceIDs}, {in.ApplicableAddonPriceIds, &out.ApplicableAddonPriceIDs},
	} {
		parsed, err := parseIDs(deref(ids.in))
		if err != nil {
			return vouchercatalogue.VoucherDraft{}, err
		}
		*ids.dest = parsed
	}
	for _, g := range deref(in.Grants) {
		grant := vouchercatalogue.Grant{EntitlementSlug: g.EntitlementSlug, ModifierType: string(g.ModifierType), ModifierValue: g.ModifierValue}
		// Both APIs store this one opaque BOOLEAN/CONFIG payload as raw JSON.
		if g.Value != nil {
			raw, err := g.Value.MarshalJSON()
			if err != nil {
				return vouchercatalogue.VoucherDraft{}, err
			}
			grant.Value = raw
		}
		out.Grants = append(out.Grants, grant)
	}
	for _, g := range deref(in.FlagGrants) {
		out.FlagGrants = append(out.FlagGrants, vouchercatalogue.FlagGrant{FlagSlug: g.FlagSlug, Variant: g.Variant})
	}
	if rr := in.RedemptionRules; rr != nil {
		out.RedemptionRules = vouchercatalogue.RedemptionRules{FirstTimeOnly: deref(rr.FirstTimeOnly), AnnualOnly: deref(rr.AnnualOnly)}
		if m := rr.MinimumSubscriptionAmount; m != nil {
			out.RedemptionRules.MinimumSubscriptionAmount = &vouchercatalogue.MinimumAmount{Currency: m.Currency, UnitAmountDecimal: m.UnitAmountDecimal}
		}
	}
	return out, nil
}

func (a adapter) createVoucher(ctx context.Context, in sdk.VoucherDraft) (sdk.Voucher, error) {
	return invoke(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) (sdk.Voucher, error) {
		draft, err := voucherDraft(in)
		if err != nil {
			return sdk.Voucher{}, err
		}
		out, err := k.Vouchers().CreateVoucher(ctx, cl, draft)
		if err != nil {
			return sdk.Voucher{}, err
		}
		return sdk.Voucher{Id: new(out.ID.String())}, nil
	})
}

func (a adapter) lookupVoucher(ctx context.Context, in sdk.VoucherCode) (sdk.Voucher, error) {
	return invoke(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) (sdk.Voucher, error) {
		out, err := k.Vouchers().LookupVoucher(ctx, cl, in.Code)
		if err != nil {
			return sdk.Voucher{}, err
		}
		return sdk.Voucher{Id: new(out.ID.String())}, nil
	})
}

func (a adapter) publishVoucher(ctx context.Context, voucher string) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		id, err := parseID(voucher)
		if err != nil {
			return err
		}
		_, err = k.Vouchers().PublishVoucher(ctx, cl, id)
		return err
	})
}

func (a adapter) archiveVoucher(ctx context.Context, voucher string) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		id, err := parseID(voucher)
		if err != nil {
			return err
		}
		_, err = k.Vouchers().ArchiveVoucher(ctx, cl, id)
		return err
	})
}

func (a adapter) deleteVoucher(ctx context.Context, voucher string) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		id, err := parseID(voucher)
		if err != nil {
			return err
		}
		return k.Vouchers().DeleteVoucher(ctx, cl, id)
	})
}

func (a adapter) deleteAddon(ctx context.Context, slug string) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		return k.Addons().DeleteAddon(ctx, cl, slug)
	})
}
