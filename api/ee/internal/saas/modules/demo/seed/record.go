package seed

import (
	"context"
	"fmt"
	"net/http"
	"slices"

	sdk "github.com/kaitencloud/sdk-go"
)

// Record keeps the list of what a run has put in the organization, so that a
// Reset can remove it whatever happens to the run. It is given the whole list
// each time the list changes, and replaces the one it had. It says nothing of
// how the dataset is written: whatever writes it calls Record.
//
// An entity addressed by a slug is listed before it is created and taken off
// if the creation is refused. A run cut short in between leaves a slug that may
// not exist, which Reset goes past, rather than an entity nobody knows of. A
// metadata field and a voucher are known by an id only once they exist, so they
// are listed right after; one that is missed is taken over by the next Seed.
type Record func(context.Context, Entities) error

// recording returns core with every operation Seed creates or takes over
// something with followed by record.
func recording(core Core, record Record) Core {
	r := &recorder{save: record, versions: map[string]int{}}
	list := &r.entities

	recorded := core
	recorded.CreateEntitlementGroup = func(ctx context.Context, in sdk.EntitlementGroupInput) error {
		return r.around(ctx, &list.EntitlementGroupSlugs, deref(in.Slug), func() error { return core.CreateEntitlementGroup(ctx, in) })
	}
	recorded.CreateEntitlement = func(ctx context.Context, in sdk.EntitlementInput) error {
		return r.around(ctx, &list.EntitlementSlugs, deref(in.Slug), func() error { return core.CreateEntitlement(ctx, in) })
	}
	recorded.UpdateEntitlement = func(ctx context.Context, slug string, in sdk.EntitlementInput) error {
		return r.around(ctx, &list.EntitlementSlugs, slug, func() error { return core.UpdateEntitlement(ctx, slug, in) })
	}
	// Nil on a port that cannot write one, which Seed reads.
	if core.CreateShapedEntitlement != nil {
		recorded.CreateShapedEntitlement = func(ctx context.Context, in sdk.EntitlementInput, shape EntitlementShape) error {
			return r.around(ctx, &list.EntitlementSlugs, deref(in.Slug), func() error { return core.CreateShapedEntitlement(ctx, in, shape) })
		}
	}
	if core.UpdateShapedEntitlement != nil {
		recorded.UpdateShapedEntitlement = func(ctx context.Context, slug string, in sdk.EntitlementInput, shape EntitlementShape) error {
			return r.around(ctx, &list.EntitlementSlugs, slug, func() error { return core.UpdateShapedEntitlement(ctx, slug, in, shape) })
		}
	}
	recorded.CreateLicense = func(ctx context.Context, in sdk.LicenseInput) (created sdk.License, err error) {
		// A later version takes its slug from its family: {family}-v{n}.
		family, slug := deref(in.Slug), deref(in.Slug)
		if in.FamilySlug != nil {
			family = *in.FamilySlug
			slug = fmt.Sprintf("%s-v%d", family, r.versions[family]+1)
		}
		if err := r.around(ctx, &list.LicenseSlugs, slug, func() error {
			created, err = core.CreateLicense(ctx, in)
			return err
		}); err != nil {
			return created, err
		}
		r.versions[family]++
		if created.Slug != nil {
			return created, r.add(ctx, &list.LicenseSlugs, *created.Slug)
		}
		return created, nil
	}
	recorded.UpdateLicenseFamily = func(ctx context.Context, slug string, in sdk.LicenseFamilyUpdate) error {
		update := func() error { return core.UpdateLicenseFamily(ctx, slug, in) }
		if deref(in.FallbackLicenseFamilySlug) == "" {
			return update()
		}
		return r.around(ctx, &list.FallbackFamilySlugs, slug, update)
	}
	recorded.CreateAddon = func(ctx context.Context, in sdk.NewAddon) error {
		return r.around(ctx, &list.AddonSlugs, deref(in.Slug), func() error { return core.CreateAddon(ctx, in) })
	}
	recorded.CreateVoucher = func(ctx context.Context, in sdk.VoucherDraft) (sdk.Voucher, error) {
		voucher, err := core.CreateVoucher(ctx, in)
		if err != nil {
			return voucher, err
		}
		return voucher, r.add(ctx, &list.VoucherIDs, deref(voucher.Id))
	}
	recorded.LookupVoucher = func(ctx context.Context, code sdk.VoucherCode) (sdk.Voucher, error) {
		voucher, err := core.LookupVoucher(ctx, code)
		if err != nil {
			return voucher, err
		}
		return voucher, r.add(ctx, &list.VoucherIDs, deref(voucher.Id))
	}
	recorded.CreateComponent = func(ctx context.Context, in sdk.ComponentInput) (created sdk.Component, err error) {
		err = r.around(ctx, &list.ComponentSlugs, deref(in.Slug), func() error {
			created, err = core.CreateComponent(ctx, in)
			return err
		})
		return created, err
	}
	recorded.CreateRelease = func(ctx context.Context, in sdk.ReleaseInput) (created sdk.Release, err error) {
		err = r.around(ctx, &list.ReleaseSlugs, deref(in.Slug), func() error {
			created, err = core.CreateRelease(ctx, in)
			return err
		})
		return created, err
	}
	recorded.CreateMetadataField = func(ctx context.Context, in sdk.MetadataFieldInput) (sdk.MetadataField, error) {
		field, err := core.CreateMetadataField(ctx, in)
		if err != nil {
			return field, err
		}
		return field, r.add(ctx, &list.MetadataFieldIDs, deref(field.Id))
	}
	recorded.UpdateMetadataField = func(ctx context.Context, id string, in sdk.MetadataFieldUpdateInput) (field sdk.MetadataField, err error) {
		err = r.around(ctx, &list.MetadataFieldIDs, id, func() error {
			field, err = core.UpdateMetadataField(ctx, id, in)
			return err
		})
		return field, err
	}
	recorded.CreateDeploymentZone = func(ctx context.Context, in sdk.DeploymentZoneInput) (created sdk.DeploymentZone, err error) {
		err = r.around(ctx, &list.DeploymentZoneSlugs, deref(in.Slug), func() error {
			created, err = core.CreateDeploymentZone(ctx, in)
			return err
		})
		return created, err
	}
	recorded.CreateCustomer = func(ctx context.Context, in sdk.CustomerInput) (created sdk.Customer, err error) {
		err = r.around(ctx, &list.CustomerSlugs, deref(in.Slug), func() error {
			created, err = core.CreateCustomer(ctx, in)
			return err
		})
		return created, err
	}
	recorded.CreateInstance = func(ctx context.Context, in sdk.InstanceInput) error {
		return r.around(ctx, &list.InstanceSlugs, deref(in.Slug), func() error { return core.CreateInstance(ctx, in) })
	}
	recorded.CreateFeatureFlag = func(ctx context.Context, in Flag) error {
		return r.around(ctx, &list.FeatureFlagSlugs, in.Slug, func() error { return core.CreateFeatureFlag(ctx, in) })
	}
	recorded.UpdateFeatureFlag = func(ctx context.Context, slug string, in Flag) error {
		return r.around(ctx, &list.FeatureFlagSlugs, slug, func() error { return core.UpdateFeatureFlag(ctx, slug, in) })
	}
	return recorded
}

type recorder struct {
	save     Record
	entities Entities
	versions map[string]int // license family slug -> its versions created
}

// add lists ref, once.
func (r *recorder) add(ctx context.Context, list *[]string, ref string) error {
	if slices.Contains(*list, ref) {
		return nil
	}
	// A new slice each time: the list last given to save is never written to.
	*list = append(slices.Clone(*list), ref)
	if err := r.save(ctx, r.entities); err != nil {
		return fmt.Errorf("record %q: %w", ref, err)
	}
	return nil
}

// around lists ref, creates it, and takes it off again when the creation was
// refused: what holds that slug, if anything does, is not the demo's.
func (r *recorder) around(ctx context.Context, list *[]string, ref string, create func() error) error {
	listed := slices.Contains(*list, ref)
	if err := r.add(ctx, list, ref); err != nil {
		return err
	}
	err := create()
	if err == nil || listed || !refused(err) {
		return err
	}
	*list = slices.DeleteFunc(slices.Clone(*list), func(other string) bool { return other == ref })
	if saveErr := r.save(ctx, r.entities); saveErr != nil {
		return fmt.Errorf("take %q off the record: %w", ref, saveErr)
	}
	return err
}

// refused reports whether kaiten answered that it did not do it. A timeout, a
// lost connection or a server error leaves that open.
func refused(err error) bool {
	status := apiStatus(err)
	return status >= 400 && status < 500 && status != http.StatusRequestTimeout
}
