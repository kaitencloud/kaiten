package seed

import (
	"context"
	"fmt"
	"slices"
)

// EntityKind is one list of Entities.
type EntityKind string

const (
	KindInstance         EntityKind = "instance"
	KindCustomer         EntityKind = "customer"
	KindVoucher          EntityKind = "voucher"
	KindAddon            EntityKind = "addon"
	KindLicense          EntityKind = "license"
	KindEntitlement      EntityKind = "entitlement"
	KindEntitlementGroup EntityKind = "entitlement_group"
	KindDeploymentZone   EntityKind = "deployment_zone"
	KindRelease          EntityKind = "release"
	KindComponent        EntityKind = "component"
	KindFeatureFlag      EntityKind = "feature_flag"
)

// AnyMissing reports whether something entities lists is no longer in the
// organization, as the principal in ctx sees it. An entity that is archived,
// retired or redeemed is there. One renamed is not: it is recorded by its slug,
// which is all a Reset could find it by.
//
// It is one list per kind recorded, and stops at the first thing missing.
//
// Two lists are left out. A metadata field cannot be deleted, only archived. And
// a fallback family is one of the licenses' families, which go with them. The
// service account is not looked at either: Reset leaves it, so it is no part of
// the data.
func AnyMissing(ctx context.Context, core Core, entities Entities) (bool, error) {
	for _, recorded := range []struct {
		kind EntityKind
		refs []string
	}{
		{KindInstance, entities.InstanceSlugs},
		{KindCustomer, entities.CustomerSlugs},
		{KindVoucher, entities.VoucherIDs},
		{KindAddon, entities.AddonSlugs},
		{KindLicense, entities.LicenseSlugs},
		{KindEntitlement, entities.EntitlementSlugs},
		{KindEntitlementGroup, entities.EntitlementGroupSlugs},
		{KindDeploymentZone, entities.DeploymentZoneSlugs},
		{KindRelease, entities.ReleaseSlugs},
		{KindComponent, entities.ComponentSlugs},
		{KindFeatureFlag, entities.FeatureFlagSlugs},
	} {
		if len(recorded.refs) == 0 {
			continue
		}
		existing, err := core.ListExisting(ctx, recorded.kind)
		if err != nil {
			return false, fmt.Errorf("list what exists of kind %s: %w", recorded.kind, err)
		}
		if slices.ContainsFunc(recorded.refs, func(ref string) bool { return !slices.Contains(existing, ref) }) {
			return true, nil
		}
	}
	return false, nil
}
