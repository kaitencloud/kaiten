package demoadapter

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/seed"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/platform/principal"
	"github.com/kaitencloud/kaiten/api/internal/kaiten"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
)

func demoContext(ctx context.Context, token string) context.Context {
	return principal.ContextWithPrincipal(ctx, &principal.Principal{
		Token: token, ExternalOrganizationID: "org_demo", Subject: "untrusted-provider-subject",
		Scopes: []string{"write:*"}, // Must never be used as Core authority.
	})
}

func TestInvokeReResolvesTheCredentialAndOpsTeamActor(t *testing.T) {
	org := externalid.DeriveOrganizationID("org_demo")
	user, ops := uuid.New(), uuid.New()
	var credentials []string
	revoked := false
	wantErr := apierrors.Unauthorized("Token.Revoked", "revoked")
	k := &kaiten.Kaiten{}
	a := adapter{
		facade: func() *kaiten.Kaiten { return k },
		resolve: func(ctx context.Context, token string) (caller.OrganizationCaller, error) {
			credentials = append(credentials, token)
			deadline, ok := ctx.Deadline()
			require.True(t, ok)
			assert.InDelta(t, operationTimeout.Seconds(), time.Until(deadline).Seconds(), 1)
			if revoked {
				return caller.OrganizationCaller{}, wantErr
			}
			if token == "ops-team-token" {
				return caller.Static(ops, org, []string{"write:entitlements"}), nil
			}
			return caller.Static(user, org, []string{"write:tokens"}), nil
		},
	}
	ctx, cancel := context.WithCancel(demoContext(t.Context(), "user-token"))
	cancel()
	ctx = context.WithoutCancel(ctx)
	var actors []uuid.UUID
	operation := func(ctx context.Context, got *kaiten.Kaiten, cl caller.OrganizationCaller) (uuid.UUID, error) {
		require.NoError(t, ctx.Err())
		require.Same(t, k, got)
		require.Equal(t, org, cl.OrganizationID())
		actors = append(actors, cl.UserID())
		return cl.UserID(), nil
	}
	_, err := invoke(a, ctx, operation)
	require.NoError(t, err)
	opsCtx := demoContext(ctx, "ops-team-token")
	_, err = invoke(a, opsCtx, operation)
	require.NoError(t, err)
	revoked = true
	_, err = invoke(a, opsCtx, operation)
	require.ErrorIs(t, err, wantErr)
	assert.Equal(t, []string{"user-token", "ops-team-token", "ops-team-token"}, credentials)
	assert.Equal(t, []uuid.UUID{user, ops}, actors, "revocation stops the next operation")
}

func TestInvokeRejectsMissingOrCrossTenantCredentialsBeforeFacade(t *testing.T) {
	for _, ctx := range []context.Context{
		t.Context(), demoContext(t.Context(), ""), demoContext(t.Context(), "other-tenant-token"),
	} {
		a := adapter{
			facade: func() *kaiten.Kaiten { t.Fatal("unbound credential reached Core"); return nil },
			resolve: func(context.Context, string) (caller.OrganizationCaller, error) {
				return caller.Static(uuid.New(), uuid.New(), []string{"write:*"}), nil
			},
		}
		err := execute(a, ctx, func(context.Context, *kaiten.Kaiten, caller.OrganizationCaller) error {
			t.Fatal("operation ran")
			return nil
		})
		require.Error(t, err)
		assert.True(t, apierrors.IsUnauthorized(err) || apierrors.IsForbidden(err))
	}
}

func TestInvokeReturnsOriginalErrorsAndLazyCoreReadiness(t *testing.T) {
	var ready *kaiten.Kaiten
	a := adapter{
		facade: func() *kaiten.Kaiten { return ready },
		resolve: func(context.Context, string) (caller.OrganizationCaller, error) {
			return caller.Static(uuid.New(), externalid.DeriveOrganizationID("org_demo"), nil), nil
		},
	}
	ctx := demoContext(t.Context(), "token")
	for _, want := range []error{
		apierrors.NotFound("DemoResource.NotFound", "not found"),
		apierrors.Conflict("DemoResource.Conflict", "conflict"), errors.New("repository failed"),
	} {
		operation := func(context.Context, *kaiten.Kaiten, caller.OrganizationCaller) error { return want }
		if ready == nil {
			require.True(t, apierrors.IsUnavailable(execute(a, ctx, operation)))
			ready = &kaiten.Kaiten{}
		}
		require.ErrorIs(t, execute(a, ctx, operation), want)
	}
}

func TestEveryDemoOperationUsesCoreScopeChecks(t *testing.T) {
	// No modules are constructed: a facade that fails to check its scope would
	// panic at its nil use case. The EE principal deliberately claims write:*.
	resolved := 0
	port := New(func() *kaiten.Kaiten { return &kaiten.Kaiten{} },
		func(context.Context, string) (caller.OrganizationCaller, error) {
			resolved++
			return caller.Static(uuid.New(), externalid.DeriveOrganizationID("org_demo"), nil), nil
		})
	ctx := demoContext(t.Context(), "validated-but-unprivileged")
	id := uuid.NewString()
	for name, operation := range map[string]func() error{
		"capabilities":                func() error { _, err := port.BillingCapabilities(ctx); return err },
		"create service account":      func() error { _, err := port.CreateServiceAccount(ctx, sdk.ServiceAccountInput{}); return err },
		"get service account":         func() error { _, err := port.GetServiceAccount(ctx, "ops-team"); return err },
		"list service account tokens": func() error { _, err := port.ListServiceAccountTokens(ctx, "ops-team"); return err },
		"mint token":                  func() error { _, err := port.CreateServiceAccountToken(ctx, "ops-team", sdk.TokenInput{}); return err },
		"revoke token":                func() error { return port.RevokeServiceAccountToken(ctx, "ops-team", "old-token") },
		"create group":                func() error { return port.CreateEntitlementGroup(ctx, sdk.EntitlementGroupInput{}) },
		"delete group":                func() error { return port.DeleteEntitlementGroup(ctx, "group") },
		"create entitlement":          func() error { return port.CreateEntitlement(ctx, sdk.EntitlementInput{}) },
		"update entitlement":          func() error { return port.UpdateEntitlement(ctx, "entitlement", sdk.EntitlementInput{}) },
		"delete entitlement":          func() error { return port.DeleteEntitlement(ctx, "entitlement") },
		"create license":              func() error { _, err := port.CreateLicense(ctx, sdk.LicenseInput{}); return err },
		"archive license":             func() error { return port.ArchiveLicense(ctx, "license") },
		"delete license":              func() error { return port.DeleteLicense(ctx, "license") },
		"assign license entitlement": func() error {
			return port.AssociateLicenseEntitlement(ctx, "license", "entitlement", seed.GrantValue{Number: new(float64(5))}, nil)
		},
		"unassign license entitlement": func() error { return port.UnassignLicenseEntitlement(ctx, "license", "entitlement") },
		"get license family":           func() error { _, err := port.GetLicenseFamily(ctx, "license"); return err },
		"update license family":        func() error { return port.UpdateLicenseFamily(ctx, "license", sdk.LicenseFamilyUpdate{}) },
		"create license price":         func() error { return port.CreateLicensePrice(ctx, "license", sdk.NewLicensePrice{}) },
		"list license prices":          func() error { _, err := port.ListLicensePrices(ctx, "license"); return err },
		"deprecate price":              func() error { return port.DeprecateLicensePrice(ctx, "license", id) },
		"create addon":                 func() error { return port.CreateAddon(ctx, sdk.NewAddon{}) },
		"delete addon":                 func() error { return port.DeleteAddon(ctx, "addon") },
		"create addon price":           func() error { return port.CreateAddonPrice(ctx, "addon", sdk.NewAddonPrice{}) },
		"assign addon entitlement":     func() error { return port.AssignAddonEntitlement(ctx, "addon", sdk.NewAddonGrant{}) },
		"list addon entitlements":      func() error { _, err := port.ListAddonEntitlements(ctx, "addon"); return err },
		"unassign addon entitlement":   func() error { return port.UnassignAddonEntitlement(ctx, "addon", "entitlement") },
		"set addon compatibility":      func() error { return port.SetAddonCompatibility(ctx, "addon", "license") },
		"update addon family":          func() error { return port.UpdateAddonFamily(ctx, "addon", sdk.AddonFamilyVisibility{}) },
		"create voucher":               func() error { _, err := port.CreateVoucher(ctx, sdk.VoucherDraft{}); return err },
		"lookup voucher":               func() error { _, err := port.LookupVoucher(ctx, sdk.VoucherCode{}); return err },
		"publish voucher":              func() error { return port.PublishVoucher(ctx, id) },
		"archive voucher":              func() error { return port.ArchiveVoucher(ctx, id) },
		"delete voucher":               func() error { return port.DeleteVoucher(ctx, id) },
		"create component":             func() error { _, err := port.CreateComponent(ctx, sdk.ComponentInput{}); return err },
		"delete component":             func() error { return port.DeleteComponent(ctx, "component") },
		"create release":               func() error { _, err := port.CreateRelease(ctx, sdk.ReleaseInput{}); return err },
		"delete release":               func() error { return port.DeleteRelease(ctx, "release") },
		"create metadata field":        func() error { _, err := port.CreateMetadataField(ctx, sdk.MetadataFieldInput{}); return err },
		"list metadata fields":         func() error { _, err := port.ListMetadataFields(ctx, "INSTANCE"); return err },
		"update metadata field":        func() error { _, err := port.UpdateMetadataField(ctx, id, sdk.MetadataFieldUpdateInput{}); return err },
		"archive metadata field":       func() error { return port.ArchiveMetadataField(ctx, id) },
		"create zone":                  func() error { _, err := port.CreateDeploymentZone(ctx, sdk.DeploymentZoneInput{}); return err },
		"update zone":                  func() error { return port.UpdateDeploymentZone(ctx, "zone", sdk.DeploymentZoneInput{}) },
		"delete zone":                  func() error { return port.DeleteDeploymentZone(ctx, "zone") },
		"create customer":              func() error { _, err := port.CreateCustomer(ctx, sdk.CustomerInput{}); return err },
		"delete customer":              func() error { return port.DeleteCustomer(ctx, "customer") },
		"create instance":              func() error { return port.CreateInstance(ctx, sdk.InstanceInput{CustomerID: id, LicenseID: id}) },
		"update instance status":       func() error { return port.UpdateInstanceStatus(ctx, "instance", "INCIDENT") },
		"delete instance":              func() error { return port.DeleteInstance(ctx, "instance") },
		"report usage":                 func() error { return port.ReportUsage(ctx, "instance", "entitlement", sdk.UsageReportInput{}) },
		"create flag":                  func() error { return port.CreateFeatureFlag(ctx, seed.Flag{}) },
		"update flag":                  func() error { return port.UpdateFeatureFlag(ctx, "flag", seed.Flag{}) },
		"delete flag":                  func() error { return port.DeleteFeatureFlag(ctx, "flag") },
		"update license notes": func() error {
			return port.UpdateLicenseEntitlementNotes(ctx, "license", []seed.CellNote{{EntitlementSlug: "entitlement", Note: "why"}})
		},
		"create shaped entitlement": func() error {
			return port.CreateShapedEntitlement(ctx, sdk.EntitlementInput{}, seed.EntitlementShape{PerResource: true})
		},
		"update shaped entitlement": func() error {
			return port.UpdateShapedEntitlement(ctx, "entitlement", sdk.EntitlementInput{}, seed.EntitlementShape{PerResource: true})
		},
		"report resource usage": func() error {
			return port.ReportResourceUsage(ctx, "instance", "entitlement", "resource", sdk.UsageReportInput{})
		},
	} {
		t.Run(name, func(t *testing.T) {
			before := resolved
			err := operation()
			require.Error(t, err)
			assert.Equal(t, scope.ErrCodeMissingScope, apierrors.GetCode(err))
			assert.Equal(t, before+1, resolved)
		})
	}
}

func TestMintingOpsTeamCannotDelegateBeyondCoreGrants(t *testing.T) {
	port := New(func() *kaiten.Kaiten { return &kaiten.Kaiten{} },
		func(context.Context, string) (caller.OrganizationCaller, error) {
			return caller.Static(uuid.New(), externalid.DeriveOrganizationID("org_demo"), []string{"write:tokens", "read:licenses"}), nil
		})
	for _, requested := range []string{"write:licenses", "write:*", "read:*", "delete:users"} {
		_, err := port.CreateServiceAccountToken(demoContext(t.Context(), "token"), "ops-team", sdk.TokenInput{
			Name: "ops-team-token", Scopes: []string{requested},
		})
		require.Error(t, err, requested)
		assert.True(t, apierrors.IsForbidden(err) || apierrors.IsValidation(err), requested)
	}
}
