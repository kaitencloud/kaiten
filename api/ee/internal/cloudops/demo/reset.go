package demo

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
)

// resetRun is the output of a future atomic reset claim, not an HTTP input.
// The store must load ownership from that organization in the same operation
// as the claim. Never acquire a running row by assuming its age proves drain.
type resetRun struct {
	Attempt, Organization, Actor uuid.UUID
	ValidUntil                   time.Time
}

// resetPort is an adapter over typed local Core use cases. Every call must
// resolve current actor authority and sandbox admission, verify the run fence,
// and check the resource is still owned by the run in its organization. An ID
// recorded by an old run is not proof that a later resource with the same slug
// belongs to it. No ambient request context, bearer, implicit system actor,
// broad delete, or cross-store transaction is allowed.
//
// A compound method below describes one legacy recipe step, not a reusable
// permit. If it needs to start several operations (e.g. list metered prices,
// deprecate a matching price, then unassign a grant), it must reauthorize and
// verify ownership/fence before each separately started operation.
type resetPort interface {
	deleteInstance(context.Context, resetRun, string) error
	resetVoucher(context.Context, resetRun, string) error
	resetAddon(context.Context, resetRun, string) error
	clearFamilyFallback(context.Context, resetRun, string) error
	unassignLicenseEntitlement(context.Context, resetRun, string, string) error
	deleteLicense(context.Context, resetRun, string) error
	deleteEntitlement(context.Context, resetRun, string) error
	deleteEntitlementGroup(context.Context, resetRun, string) error
	deleteDeploymentZone(context.Context, resetRun, string) error
	deleteRelease(context.Context, resetRun, string) error
	deleteComponent(context.Context, resetRun, string) error
	archiveMetadataField(context.Context, resetRun, string) error
	deleteCustomer(context.Context, resetRun, string) error
	deleteFeatureFlag(context.Context, resetRun, string) error
}

var (
	errResetResourceAbsent = errors.New("demo-owned resource is definitely absent")
	// Only known protected history is mapped to this result. A generic
	// conflict is not retained.
	errResetRetainedHistory = errors.New("demo resource is retained by protected history")
)

type retainedReset struct {
	Vouchers, Entitlements, FeatureFlags []string
	ServiceAccount                       string
}

// resetOwned is the legacy reset ordering over the ownership snapshot. It does
// not claim or finish a run. An ambiguous effect or error stops, leaving the
// durable ownership intact for reconciliation; do not rerun based on this
// function returning an error. These operations are not served yet.
func resetOwned(ctx context.Context, port resetPort, run resetRun, owned entities) (retainedReset, error) {
	var retained retainedReset
	if port == nil || run.Attempt == uuid.Nil || run.Organization == uuid.Nil || run.Actor == uuid.Nil || run.ValidUntil.IsZero() {
		return retained, errors.New("demo reset requires a bound, authorized claim")
	}
	if err := resetAllowed(ctx, run); err != nil {
		return retained, err
	}
	ctx, cancel := context.WithDeadline(ctx, run.ValidUntil)
	defer cancel()
	if len(owned.LicenseSlugs) > 512 || len(owned.EntitlementSlugs) > 512 ||
		len(owned.LicenseSlugs)*len(owned.EntitlementSlugs) > 4096 {
		return retained, errors.New("stored demo grant scope exceeds the reset bound")
	}
	a := owned
	stages := []struct {
		name string
		ids  []string
		do   func(context.Context, resetRun, string) error
		kept *[]string
	}{
		{"delete instance", a.InstanceSlugs, port.deleteInstance, nil},
		{"reset voucher", a.VoucherIDs, port.resetVoucher, &retained.Vouchers},
		{"reset add-on", a.AddonSlugs, port.resetAddon, nil},
		{"clear family fallback", a.FallbackFamilySlugs, port.clearFamilyFallback, nil},
		{"unassign license grants", a.LicenseSlugs, func(ctx context.Context, run resetRun, license string) error {
			for _, entitlement := range a.EntitlementSlugs {
				if err := resetAllowed(ctx, run); err != nil {
					return err
				}
				if err := port.unassignLicenseEntitlement(ctx, run, license, entitlement); err != nil && !errors.Is(err, errResetResourceAbsent) {
					return err
				}
			}
			return nil
		}, nil},
		{"delete license", reversed(a.LicenseSlugs), port.deleteLicense, nil},
		{"delete entitlement", a.EntitlementSlugs, port.deleteEntitlement, &retained.Entitlements},
		{"delete entitlement group", a.EntitlementGroupSlugs, port.deleteEntitlementGroup, nil},
		{"delete deployment zone", a.DeploymentZoneSlugs, port.deleteDeploymentZone, nil},
		{"delete release", reversed(a.ReleaseSlugs), port.deleteRelease, nil},
		{"delete component", reversed(a.ComponentSlugs), port.deleteComponent, nil},
		{"archive metadata field", a.MetadataFieldIDs, port.archiveMetadataField, nil},
		{"delete customer", a.CustomerSlugs, port.deleteCustomer, nil},
		{"delete feature flag", a.FeatureFlagSlugs, port.deleteFeatureFlag, &retained.FeatureFlags},
	}
	// Do not mix a possibly corrupt ownership list with partially executed
	// writes. Slugs/IDs stay opaque and the adapter checks exact ownership.
	for _, stage := range stages {
		if len(stage.ids) > 512 {
			return retained, errors.New("stored demo ownership exceeds the reset bound")
		}
		seen := make(map[string]struct{}, len(stage.ids))
		for _, id := range stage.ids {
			if _, duplicate := seen[id]; len(id) == 0 || len(id) > 255 || duplicate {
				return retained, errors.New("invalid or repeated stored demo ownership identity")
			}
			seen[id] = struct{}{}
		}
	}
	for _, stage := range stages {
		for _, id := range stage.ids {
			if err := resetAllowed(ctx, run); err != nil {
				return retained, err
			}
			err := stage.do(ctx, run, id)
			switch {
			case err == nil || errors.Is(err, errResetResourceAbsent):
			case stage.kept != nil && errors.Is(err, errResetRetainedHistory):
				*stage.kept = append(*stage.kept, id)
			default:
				return retained, fmt.Errorf("demo reset: %s: %w", stage.name, err)
			}
		}
	}
	// The legacy seeded service account is deliberately not deleted here.
	retained.ServiceAccount = a.ServiceAccountSlug
	return retained, nil
}

func reversed(ids []string) []string {
	ids = slices.Clone(ids)
	slices.Reverse(ids)
	return ids
}

func resetAllowed(ctx context.Context, run resetRun) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if !time.Now().Before(run.ValidUntil) {
		return errors.New("demo reset actor authorization expired")
	}
	return nil
}
