package seed

import (
	"context"
	"fmt"
	"testing"

	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

func TestAsOpsTeamTakesOverWithNativeCoreConflictAndUsesMintedCredential(t *testing.T) {
	var calls []string
	core := Core{
		CreateServiceAccount: func(ctx context.Context, in sdk.ServiceAccountInput) (sdk.ServiceAccount, error) {
			p, _ := principal.FromContext(ctx)
			require.Equal(t, "caller-token", p.Token)
			calls = append(calls, "create")
			return sdk.ServiceAccount{}, fmt.Errorf("wrapped: %w", apierrors.Conflict("CreateServiceAccount.SlugConflict", "taken"))
		},
		GetServiceAccount: func(ctx context.Context, slug string) (sdk.ServiceAccount, error) {
			calls = append(calls, "get")
			require.Equal(t, "ops-team", slug)
			return sdk.ServiceAccount{ExternalId: new("ops-subject")}, nil
		},
		ListServiceAccountTokens: func(ctx context.Context, slug string) ([]sdk.Token, error) {
			calls = append(calls, "list")
			return []sdk.Token{
				{Name: "ops-team-token", Slug: new("old")},
				{Name: "other", Slug: new("keep")},
			}, nil
		},
		RevokeServiceAccountToken: func(ctx context.Context, slug, token string) error {
			calls = append(calls, "revoke")
			require.Equal(t, "old", token)
			return nil
		},
		CreateServiceAccountToken: func(ctx context.Context, slug string, in sdk.TokenInput) (sdk.PlainToken, error) {
			calls = append(calls, "mint")
			require.Equal(t, "ops-team", slug)
			assert.ElementsMatch(t, append(append([]string{}, opsTeamAccount.Token.Scopes...), opsTeamBillingScopes...), in.Scopes)
			return sdk.PlainToken{Token: new("fresh-ops-token")}, nil
		},
	}
	ctx, err := asOpsTeam(callerContext(), core, true)
	require.NoError(t, err)
	p, ok := principal.FromContext(ctx)
	require.True(t, ok)
	assert.Equal(t, "fresh-ops-token", p.Token)
	assert.Equal(t, "org_demo", p.ExternalOrganizationID)
	assert.Nil(t, p.Scopes, "the new principal does not claim authority: Core must validate the minted token")
	assert.Equal(t, []string{"create", "get", "list", "revoke", "mint"}, calls)
	original, _ := principal.FromContext(callerContext())
	assert.Equal(t, "caller-token", original.Token)
}

func TestSeedValidatesOpsCredentialBeforeAnyDomainWrite(t *testing.T) {
	denied := apierrors.Unauthorized("Token.Revoked", "Ops Team token is invalid")
	core := Core{
		BillingCapabilities: func(context.Context) (sdk.BillingCapabilities, error) { return sdk.BillingCapabilities{}, nil },
		CreateServiceAccount: func(context.Context, sdk.ServiceAccountInput) (sdk.ServiceAccount, error) {
			return sdk.ServiceAccount{}, nil
		},
		CreateServiceAccountToken: func(context.Context, string, sdk.TokenInput) (sdk.PlainToken, error) {
			return sdk.PlainToken{Token: new("minted-token")}, nil
		},
		CreateEntitlementGroup: func(ctx context.Context, _ sdk.EntitlementGroupInput) error {
			p, _ := principal.FromContext(ctx)
			require.Equal(t, "minted-token", p.Token)
			return denied
		},
	}
	entities, err := Seed(callerContext(), core)
	require.ErrorIs(t, err, denied)
	assert.Empty(t, entities)
}

func TestResetPreservesNativeCoreErrorsAndCaller(t *testing.T) {
	ctx := callerContext()
	var calls []string
	check := func(got context.Context, name string) {
		require.Same(t, ctx, got)
		p, _ := principal.FromContext(got)
		require.Equal(t, "caller-token", p.Token)
		calls = append(calls, name)
	}
	core := Core{
		DeleteInstance: func(ctx context.Context, slug string) error {
			check(ctx, "instance")
			return fmt.Errorf("wrapped: %w", apierrors.NotFound("DeleteInstance.NotFound", "gone"))
		},
		DeleteVoucher: func(ctx context.Context, id string) error {
			check(ctx, "voucher")
			return apierrors.Conflict("DeleteVoucher.Redeemed", "redeemed")
		},
		ArchiveVoucher: func(ctx context.Context, id string) error {
			check(ctx, "archive voucher")
			return apierrors.Conflict("ArchiveVoucher.AlreadyArchived", "archived")
		},
		DeleteEntitlement: func(ctx context.Context, slug string) error {
			check(ctx, "entitlement")
			return apierrors.Conflict("DeleteEntitlement.InUseConflict", "held")
		},
		DeleteFeatureFlag: func(ctx context.Context, slug string) error {
			check(ctx, "flag")
			return apierrors.Conflict("DeleteFeatureFlag.InUseConflict", "held")
		},
	}
	entities := Entities{InstanceSlugs: []string{"i"}, VoucherIDs: []string{"v"}, EntitlementSlugs: []string{"e"}, FeatureFlagSlugs: []string{"f"}}
	require.NoError(t, Reset(ctx, core, entities))
	assert.Equal(t, []string{"instance", "voucher", "archive voucher", "entitlement", "flag"}, calls)

	denied := apierrors.Forbidden("Scope.Missing", "reset refused")
	core.DeleteInstance = func(context.Context, string) error { return denied }
	require.ErrorIs(t, Reset(ctx, core, entities), denied)
	assert.Len(t, calls, 5, "scope refusal stops reset; it is not treated as gone")
}

func TestResetNativeMeteredPriceConflictDeprecatesOnlyItsActivePrice(t *testing.T) {
	attempts := 0
	var deprecated []string
	core := Core{
		UnassignLicenseEntitlement: func(context.Context, string, string) error {
			attempts++
			if attempts == 1 {
				return apierrors.Conflict("DeleteLicenseEntitlement.MeteredByPrice", "active price")
			}
			return nil
		},
		ListLicensePrices: func(context.Context, string) ([]sdk.Price, error) {
			return []sdk.Price{
				{Id: new("active"), Status: sdk.PriceStatusACTIVE, Metered: &sdk.PriceMeter{EntitlementSlug: "orders"}},
				{Id: new("old"), Status: sdk.PriceStatusDEPRECATED, Metered: &sdk.PriceMeter{EntitlementSlug: "orders"}},
				{Id: new("other"), Status: sdk.PriceStatusACTIVE, Metered: &sdk.PriceMeter{EntitlementSlug: "seats"}},
			}, nil
		},
		DeprecateLicensePrice: func(_ context.Context, _ string, id string) error { deprecated = append(deprecated, id); return nil },
	}
	require.NoError(t, unassignEntitlement(t.Context(), core, "license", "orders"))
	assert.Equal(t, []string{"active"}, deprecated)
	assert.Equal(t, 2, attempts)
}

func TestWithFlagGrantUsesThePinnedSDKFieldWithoutJSONDispatch(t *testing.T) {
	first := withFlagGrant(sdk.VoucherDraft{}, "tracking", "on")
	require.NotNil(t, first.FlagGrants)
	require.Len(t, *first.FlagGrants, 1)
	assert.Equal(t, "tracking", (*first.FlagGrants)[0].FlagSlug)
	assert.Equal(t, "on", (*first.FlagGrants)[0].Variant)
	second := withFlagGrant(first, "beta", "off")
	require.Len(t, *second.FlagGrants, 1)
	assert.Equal(t, "beta", (*second.FlagGrants)[0].FlagSlug)
	assert.Equal(t, "tracking", (*first.FlagGrants)[0].FlagSlug, "replacing the grant must not mutate the original draft")
}

func TestTakeoverDoesNotIgnoreOtherNativeConflicts(t *testing.T) {
	denied := apierrors.Conflict("CreateServiceAccount.LimitReached", "too many accounts")
	core := Core{CreateServiceAccount: func(context.Context, sdk.ServiceAccountInput) (sdk.ServiceAccount, error) {
		return sdk.ServiceAccount{}, denied
	}}
	_, _, err := ensureServiceAccount(callerContext(), core, opsTeamAccount)
	require.ErrorIs(t, err, denied)
}
