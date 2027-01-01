package demoadapter

import (
	"context"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/seed"
	"github.com/kaitencloud/kaiten/api/internal/kaiten"
	addoncatalogue "github.com/kaitencloud/kaiten/api/internal/modules/addons/catalogue"
	componentschema "github.com/kaitencloud/kaiten/api/internal/modules/components/schema"
	customerschema "github.com/kaitencloud/kaiten/api/internal/modules/customers/schema"
	zoneschema "github.com/kaitencloud/kaiten/api/internal/modules/deploymentzones/schema"
	entitlementschema "github.com/kaitencloud/kaiten/api/internal/modules/entitlements/schema"
	flagschema "github.com/kaitencloud/kaiten/api/internal/modules/featureflags/schema"
	instanceschema "github.com/kaitencloud/kaiten/api/internal/modules/instances/schema"
	licenseschema "github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	releaseschema "github.com/kaitencloud/kaiten/api/internal/modules/releases/schema"
	vouchercatalogue "github.com/kaitencloud/kaiten/api/internal/modules/vouchers/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	"github.com/kaitencloud/kaiten/api/internal/shared/pagination"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// listExisting reads every page of one kind. No filter is passed: an archived
// or retired object is in Core's lists like any other.
func (a adapter) listExisting(ctx context.Context, kind seed.EntityKind) ([]string, error) {
	switch kind {
	case seed.KindInstance:
		return allRefs(ctx, a, func(k *kaiten.Kaiten) pageOf[*instanceschema.Instance] { return k.Instances().List },
			func(v *instanceschema.Instance) string { return v.Slug })
	case seed.KindCustomer:
		return allRefs(ctx, a, func(k *kaiten.Kaiten) pageOf[*customerschema.Customer] { return k.Customers().List },
			func(v *customerschema.Customer) string { return v.Slug })
	case seed.KindVoucher:
		return allRefs(ctx, a, func(k *kaiten.Kaiten) pageOf[vouchercatalogue.Voucher] {
			return func(ctx context.Context, cl caller.OrganizationCaller, limit int32, cursor *string) (pagination.Page[vouchercatalogue.Voucher], error) {
				return k.Vouchers().ListVouchers(ctx, cl, "", "", "", deref(cursor), limit)
			}
		}, func(v vouchercatalogue.Voucher) string { return v.ID.String() })
	case seed.KindAddon:
		return allRefs(ctx, a, func(k *kaiten.Kaiten) pageOf[addoncatalogue.Addon] {
			return func(ctx context.Context, cl caller.OrganizationCaller, limit int32, cursor *string) (pagination.Page[addoncatalogue.Addon], error) {
				return k.Addons().ListAddons(ctx, cl, "", "", deref(cursor), limit)
			}
		}, func(v addoncatalogue.Addon) string { return v.Slug })
	case seed.KindLicense:
		return allRefs(ctx, a, func(k *kaiten.Kaiten) pageOf[*licenseschema.License] { return k.Licenses().List },
			func(v *licenseschema.License) string { return v.Slug })
	case seed.KindEntitlement:
		return allRefs(ctx, a, func(k *kaiten.Kaiten) pageOf[*entitlementschema.Entitlement] { return k.Entitlements().List },
			func(v *entitlementschema.Entitlement) string { return v.Slug })
	case seed.KindEntitlementGroup:
		return allRefs(ctx, a, func(k *kaiten.Kaiten) pageOf[*entitlementschema.EntitlementGroup] {
			return k.Entitlements().ListGroups
		}, func(v *entitlementschema.EntitlementGroup) string { return v.Slug })
	case seed.KindDeploymentZone:
		return allRefs(ctx, a, func(k *kaiten.Kaiten) pageOf[*zoneschema.DeploymentZone] { return k.DeploymentZones().List },
			func(v *zoneschema.DeploymentZone) string { return v.Slug })
	case seed.KindRelease:
		return allRefs(ctx, a, func(k *kaiten.Kaiten) pageOf[*releaseschema.Release] { return k.Releases().List },
			func(v *releaseschema.Release) string { return v.Slug })
	case seed.KindComponent:
		return allRefs(ctx, a, func(k *kaiten.Kaiten) pageOf[*componentschema.Component] { return k.Components().List },
			func(v *componentschema.Component) string { return v.Slug })
	case seed.KindFeatureFlag:
		return allRefs(ctx, a, func(k *kaiten.Kaiten) pageOf[flagschema.FeatureFlag] { return k.FeatureFlags().List },
			func(v flagschema.FeatureFlag) string { return v.Slug })
	default:
		return nil, apierrors.Validation("Demo.InvalidEntityKind", "unknown demo entity kind: "+string(kind))
	}
}

// pageOf is the shape of the facades' list methods.
type pageOf[T any] func(context.Context, caller.OrganizationCaller, int32, *string) (pagination.Page[T], error)

func allRefs[T any](ctx context.Context, a adapter, list func(*kaiten.Kaiten) pageOf[T], ref func(T) string) ([]string, error) {
	var refs []string
	var cursor *string
	for {
		page, err := invoke(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) (pagination.Page[T], error) {
			return list(k)(ctx, cl, pagination.MaxLimit, cursor)
		})
		if err != nil {
			return nil, err
		}
		for _, item := range page.Items {
			refs = append(refs, ref(item))
		}
		if cursor = page.NextCursor; cursor == nil {
			return refs, nil
		}
	}
}
