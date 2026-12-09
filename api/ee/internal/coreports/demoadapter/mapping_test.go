package demoadapter

import (
	"testing"
	"time"

	"github.com/google/uuid"
	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/seed"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/period"
	entitlementschema "github.com/kaitencloud/kaiten/api/internal/modules/entitlements/schema"
	flagschema "github.com/kaitencloud/kaiten/api/internal/modules/featureflags/schema"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/reportentitlementusagemetric"
	licenseschema "github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
)

func TestUsageMappingPreservesAppendWithoutInventingIdempotency(t *testing.T) {
	in := sdk.UsageReportInput{Value: 3, Behavior: sdk.Append, Metadata: map[string]any{"kind": "demo"}}
	cmd := usageCommand(in)
	assert.Equal(t, float64(3), cmd.Value)
	assert.Equal(t, reportentitlementusagemetric.BehaviorAppend, cmd.Behavior)
	assert.Equal(t, in.Metadata, cmd.Metadata)
	assert.Nil(t, cmd.TransactionID, "normal demo reports are not idempotent")
	in.TransactionID = "report:42"
	assert.Equal(t, new("report:42"), usageCommand(in).TransactionID)
}

func TestEntitlementMappingPreservesResetAndSaleUnits(t *testing.T) {
	in := sdk.EntitlementInput{
		Name: "Orders", Type: new(sdk.EntitlementType("NUMBER")),
		AggregationMethod: new(sdk.EntitlementAggregationMethod("SUM")),
		ResetPeriod:       new(sdk.EntitlementResetPeriod("MONTH")), ResetAnchor: new(sdk.EntitlementResetAnchor("CALENDAR")),
		GroupSlugs: []string{"ops"}, Icon: new("lucide:shopping-cart"), UnitSingular: new("order"), UnitPlural: new("orders"),
		SaleUnitSingular: new("pack"), SaleUnitPlural: new("packs"), SaleUnitFactor: new(float64(100)),
		DisplayOrder: new(int32(2)), UserFacing: new(true), WarningThresholdPercent: new(int32(80)),
	}
	cmd := entitlementFields(in)
	assert.Equal(t, entitlementschema.Type("NUMBER"), *cmd.Type)
	assert.Equal(t, entitlementschema.AggregationMethod("SUM"), *cmd.AggregationMethod)
	assert.Equal(t, period.Month, *cmd.ResetPeriod)
	assert.Equal(t, period.Calendar, *cmd.ResetAnchor)
	assert.Equal(t, in.GroupSlugs, cmd.GroupSlugs)
	assert.Equal(t, in.Icon, cmd.Icon)
	assert.Equal(t, in.UnitSingular, cmd.UnitSingular)
	assert.Equal(t, in.UnitPlural, cmd.UnitPlural)
	assert.Equal(t, in.SaleUnitSingular, cmd.SaleUnitSingular)
	assert.Equal(t, in.SaleUnitPlural, cmd.SaleUnitPlural)
	assert.Equal(t, in.SaleUnitFactor, cmd.SaleUnitFactor)
	assert.Equal(t, in.DisplayOrder, cmd.DisplayOrder)
	assert.Equal(t, in.UserFacing, cmd.UserFacing)
	assert.Equal(t, in.WarningThresholdPercent, cmd.WarningThresholdPercent)
}

func TestFeatureFlagMappingPreservesRuleOrderDefaultAndRollout(t *testing.T) {
	in := seed.Flag{
		Name: "Beta", Slug: "beta", Type: sdk.FeatureFlagTypeBoolean,
		Description: new("beta demo"), Enabled: true, EventName: "beta.evaluated",
		Metadata: map[string]any{"stage": "public_beta"}, DefaultVariant: "off",
		Variants: []sdk.Variant{{Name: "on", Value: true}, {Name: "off", Value: false}},
		Targetings: []seed.FlagTargeting{
			{Name: "Opted out", Rule: "true", Variant: "off"},
			{Name: "Rollout", Rule: "true", Distribution: map[string]int64{"on": 50, "off": 50}},
		},
	}
	got, err := featureFlag(in)
	require.NoError(t, err)
	assert.Equal(t, in.Name, got.Name)
	assert.Equal(t, in.Slug, got.Slug)
	assert.Equal(t, string(in.Type), got.Type)
	assert.Equal(t, in.Metadata, got.Metadata)
	assert.Equal(t, in.Description, got.Description)
	assert.Equal(t, in.Enabled, got.Enabled)
	assert.Equal(t, in.EventName, got.EventName)
	assert.Equal(t, []string{"off"}, got.DefaultVariant.Value.GetVariants())
	require.Len(t, got.Targetings, 2)
	assert.Equal(t, "Opted out", got.Targetings[0].GetName())
	assert.Equal(t, "true", got.Targetings[0].GetRule().Value)
	require.IsType(t, &flagschema.BasicTargeting{}, got.Targetings[0])
	require.IsType(t, &flagschema.RolloutPercentageTargeting{}, got.Targetings[1])
	assert.Equal(t, in.Targetings[1].Distribution, got.Targetings[1].(*flagschema.RolloutPercentageTargeting).Distribution)
	assert.Equal(t, true, got.Variants[0].Value)
	assert.Equal(t, false, got.Variants[1].Value)
	in.Targetings[0].Rule = "invalid("
	_, err = featureFlag(in)
	require.Error(t, err)
}

func TestVoucherMappingPreservesIDsGrantsAndRules(t *testing.T) {
	id := uuid.New()
	now := time.Now().UTC()
	in := sdk.VoucherDraft{
		Name: "Bundle", Code: new("NEW-LOCATION"), Description: new("demo bundle"),
		VoucherType: "COMPOSITE", Duration: "REPEATING", DurationInPeriods: new(int32(3)), MaxRedemptions: new(int32(100)),
		StartsAt: &now, ExpiresAt: new(now.Add(time.Hour)), PriceDiscountType: new(sdk.VoucherDraftPriceDiscountType("PERCENTAGE")),
		PriceDiscountValue: new("10"), PriceAppliesTo: new(sdk.VoucherDraftPriceAppliesTo("LICENSE_BASE")),
		ApplicableLicenseIds: &[]string{id.String()}, ApplicableAddonIds: &[]string{id.String()},
		ApplicableLicensePriceIds: &[]string{id.String()}, ApplicableAddonPriceIds: &[]string{id.String()},
		Grants: &[]sdk.Grant{{EntitlementSlug: "drivers", ModifierType: "ADD", ModifierValue: new("2")}},
		RedemptionRules: &sdk.RedemptionRules{FirstTimeOnly: new(true), AnnualOnly: new(true),
			MinimumSubscriptionAmount: &sdk.MinimumAmount{Currency: "EUR", UnitAmountDecimal: "1000"}},
	}
	in.FlagGrants = new(append(deref(in.FlagGrants), struct {
		FlagSlug string `json:"flagSlug"`
		Variant  string `json:"variant"`
	}{FlagSlug: "tracking", Variant: "on"}))
	out, err := voucherDraft(in)
	require.NoError(t, err)
	assert.Equal(t, in.Name, out.Name)
	assert.Equal(t, in.Code, out.Code)
	assert.Equal(t, in.Description, out.Description)
	assert.Equal(t, "COMPOSITE", out.VoucherType)
	assert.Equal(t, "REPEATING", out.Duration)
	assert.Equal(t, in.DurationInPeriods, out.DurationInPeriods)
	assert.Equal(t, in.MaxRedemptions, out.MaxRedemptions)
	assert.Equal(t, in.StartsAt, out.StartsAt)
	assert.Equal(t, in.ExpiresAt, out.ExpiresAt)
	assert.Equal(t, new("PERCENTAGE"), out.PriceDiscountType)
	assert.Equal(t, in.PriceDiscountValue, out.PriceDiscountValue)
	assert.Equal(t, new("LICENSE_BASE"), out.PriceAppliesTo)
	assert.Equal(t, []uuid.UUID{id}, out.ApplicableLicenseIDs)
	assert.Equal(t, []uuid.UUID{id}, out.ApplicableAddonIDs)
	assert.Equal(t, []uuid.UUID{id}, out.ApplicableLicensePriceIDs)
	assert.Equal(t, []uuid.UUID{id}, out.ApplicableAddonPriceIDs)
	require.Len(t, out.Grants, 1)
	assert.Equal(t, "drivers", out.Grants[0].EntitlementSlug)
	assert.Equal(t, "ADD", out.Grants[0].ModifierType)
	assert.Equal(t, new("2"), out.Grants[0].ModifierValue)
	require.Len(t, out.FlagGrants, 1)
	assert.Equal(t, "tracking", out.FlagGrants[0].FlagSlug)
	assert.Equal(t, "on", out.FlagGrants[0].Variant)
	assert.True(t, out.RedemptionRules.FirstTimeOnly)
	assert.True(t, out.RedemptionRules.AnnualOnly)
	assert.Equal(t, "1000", out.RedemptionRules.MinimumSubscriptionAmount.UnitAmountDecimal)
	in.ApplicableLicenseIds = &[]string{"not-a-UUID"}
	_, err = voucherDraft(in)
	require.Error(t, err)
}

func TestNoteMappingKeepsEachCellItsTextAndMark(t *testing.T) {
	cmd := noteCommand([]seed.CellNote{
		{EntitlementSlug: "menu-items", Note: "Doubled."},
		{EntitlementSlug: "delivery-drivers", Note: "To decide.", ToDecide: true},
	})
	assert.Equal(t, []licenseschema.LicenseEntitlementNoteEntry{
		{EntitlementSlug: "menu-items", Note: "Doubled."},
		{EntitlementSlug: "delivery-drivers", Note: "To decide.", ToDecide: true},
	}, cmd.Entries)
}

func TestShapeMappingMakesCombinedAndPerResourceEntitlements(t *testing.T) {
	usageSource, sources, limitScope := shapedFields(seed.EntitlementShape{Sources: []seed.EntitlementSource{
		{EntitlementSlug: "monthly-orders", Weight: "1"},
		{EntitlementSlug: "monthly-reservations", Weight: "0.5"},
	}})
	assert.Equal(t, entitlementschema.CombinedUsage, *usageSource)
	assert.Equal(t, []entitlementschema.EntitlementSource{
		{EntitlementSlug: "monthly-orders", Weight: "1"},
		{EntitlementSlug: "monthly-reservations", Weight: "0.5"},
	}, sources)
	assert.Nil(t, limitScope, "a combined entitlement counts per instance")

	usageSource, sources, limitScope = shapedFields(seed.EntitlementShape{PerResource: true})
	assert.Nil(t, usageSource, "calculated, the default")
	assert.Nil(t, sources)
	assert.Equal(t, entitlementschema.LimitScopeResource, *limitScope)

	usageSource, sources, limitScope = shapedFields(seed.EntitlementShape{})
	assert.Nil(t, usageSource)
	assert.Nil(t, sources)
	assert.Nil(t, limitScope)
}

func TestResourceUsageMappingNamesTheResource(t *testing.T) {
	cmd, err := resourceUsageCommand("shibuya", sdk.UsageReportInput{Value: 120, Behavior: sdk.Append})
	require.NoError(t, err)
	assert.Equal(t, new("shibuya"), cmd.ResourceKey)
	assert.Equal(t, float64(120), cmd.Value)
	assert.Equal(t, reportentitlementusagemetric.BehaviorAppend, cmd.Behavior)

	for _, key := range []string{"", ".", "..", "two words", "slash/key"} {
		_, err := resourceUsageCommand(key, sdk.UsageReportInput{Value: 1, Behavior: sdk.Append})
		require.Errorf(t, err, "%q", key)
	}
}
