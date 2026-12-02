package demo

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

type resetRecorder struct {
	t        *testing.T
	run      resetRun
	ops      []string
	outcomes map[string]error
}

func (r *resetRecorder) record(ctx context.Context, run resetRun, op string) error {
	require.Equal(r.t, r.run, run)
	deadline, bounded := ctx.Deadline()
	require.True(r.t, bounded)
	require.False(r.t, deadline.After(run.ValidUntil))
	r.ops = append(r.ops, op)
	return r.outcomes[op]
}

func (r *resetRecorder) deleteInstance(c context.Context, run resetRun, id string) error {
	return r.record(c, run, "instance:"+id)
}
func (r *resetRecorder) resetVoucher(c context.Context, run resetRun, id string) error {
	return r.record(c, run, "voucher:"+id)
}
func (r *resetRecorder) resetAddon(c context.Context, run resetRun, id string) error {
	return r.record(c, run, "addon:"+id)
}
func (r *resetRecorder) clearFamilyFallback(c context.Context, run resetRun, id string) error {
	return r.record(c, run, "fallback:"+id)
}
func (r *resetRecorder) unassignLicenseEntitlement(c context.Context, run resetRun, license, entitlement string) error {
	return r.record(c, run, "grant:"+license+"/"+entitlement)
}
func (r *resetRecorder) deleteLicense(c context.Context, run resetRun, id string) error {
	return r.record(c, run, "license:"+id)
}
func (r *resetRecorder) deleteEntitlement(c context.Context, run resetRun, id string) error {
	return r.record(c, run, "entitlement:"+id)
}
func (r *resetRecorder) deleteEntitlementGroup(c context.Context, run resetRun, id string) error {
	return r.record(c, run, "entitlement-group:"+id)
}
func (r *resetRecorder) deleteDeploymentZone(c context.Context, run resetRun, id string) error {
	return r.record(c, run, "zone:"+id)
}
func (r *resetRecorder) deleteRelease(c context.Context, run resetRun, id string) error {
	return r.record(c, run, "release:"+id)
}
func (r *resetRecorder) deleteComponent(c context.Context, run resetRun, id string) error {
	return r.record(c, run, "component:"+id)
}
func (r *resetRecorder) archiveMetadataField(c context.Context, run resetRun, id string) error {
	return r.record(c, run, "field:"+id)
}
func (r *resetRecorder) deleteCustomer(c context.Context, run resetRun, id string) error {
	return r.record(c, run, "customer:"+id)
}
func (r *resetRecorder) deleteFeatureFlag(c context.Context, run resetRun, id string) error {
	return r.record(c, run, "flag:"+id)
}

func freshReset() resetRun {
	return resetRun{Attempt: uuid.New(), Organization: uuid.New(), Actor: uuid.New(), ValidUntil: time.Now().Add(time.Minute)}
}

func TestResetRecipeUsesOnlyRecordedResourcesInLegacyOrder(t *testing.T) {
	run := freshReset()
	port := &resetRecorder{t: t, run: run, outcomes: map[string]error{
		"instance:gone": errResetResourceAbsent, "voucher:retained": errResetRetainedHistory,
		"entitlement:quota": errResetRetainedHistory, "flag:history": errResetRetainedHistory,
	}}
	owned := entities{
		InstanceSlugs: []string{"gone"}, VoucherIDs: []string{"retained"}, AddonSlugs: []string{"extra"},
		FallbackFamilySlugs: []string{"fallback"}, LicenseSlugs: []string{"version1", "version2"},
		EntitlementSlugs: []string{"quota"}, EntitlementGroupSlugs: []string{"group"}, DeploymentZoneSlugs: []string{"zone"},
		ReleaseSlugs: []string{"first", "last"}, ComponentSlugs: []string{"base", "dependent"}, MetadataFieldIDs: []string{"archivable"},
		CustomerSlugs: []string{"customer"}, FeatureFlagSlugs: []string{"history"}, ServiceAccountSlug: "sdk",
	}
	got, err := resetOwned(t.Context(), port, run, owned)
	require.NoError(t, err)
	require.Equal(t, []string{"instance:gone", "voucher:retained", "addon:extra", "fallback:fallback",
		"grant:version1/quota", "grant:version2/quota", "license:version2", "license:version1", "entitlement:quota",
		"entitlement-group:group", "zone:zone", "release:last", "release:first", "component:dependent", "component:base",
		"field:archivable", "customer:customer", "flag:history"}, port.ops)
	require.Equal(t, retainedReset{Vouchers: []string{"retained"}, Entitlements: []string{"quota"}, FeatureFlags: []string{"history"}, ServiceAccount: "sdk"}, got)
	require.Equal(t, []string{"version1", "version2"}, owned.LicenseSlugs)
}

func TestResetStopsAfterAuthorityOrEffectUncertainty(t *testing.T) {
	for _, failure := range []error{errors.New("lost reply"), errors.New("revoked actor"), errors.New("different owner generation")} {
		t.Run(failure.Error(), func(t *testing.T) {
			run := freshReset()
			port := &resetRecorder{t: t, run: run, outcomes: map[string]error{"voucher:unresolved": failure}}
			_, err := resetOwned(t.Context(), port, run, entities{
				InstanceSlugs: []string{"first"}, VoucherIDs: []string{"unresolved"}, AddonSlugs: []string{"untouched"},
			})
			require.ErrorIs(t, err, failure)
			require.Equal(t, []string{"instance:first", "voucher:unresolved"}, port.ops)
		})
	}
}

func TestResetMismatchedOrExpiredRunAndCorruptOwnershipHaveNoEffects(t *testing.T) {
	for _, name := range []string{"no actor", "no attempt", "expired", "late invalid item", "duplicate", "unbounded product"} {
		t.Run(name, func(t *testing.T) {
			run := freshReset()
			owned := entities{InstanceSlugs: []string{"untouched"}}
			switch name {
			case "no actor":
				run.Actor = uuid.Nil
			case "no attempt":
				run.Attempt = uuid.Nil
			case "expired":
				run.ValidUntil = time.Now().Add(-time.Minute)
			case "late invalid item":
				owned.FeatureFlagSlugs = []string{""}
			case "duplicate":
				owned.CustomerSlugs = []string{"same", "same"}
			case "unbounded product":
				owned.LicenseSlugs, owned.EntitlementSlugs = make([]string, 100), make([]string, 100)
			}
			port := &resetRecorder{t: t, run: run}
			_, err := resetOwned(t.Context(), port, run, owned)
			require.Error(t, err)
			require.Empty(t, port.ops)
		})
	}
}
