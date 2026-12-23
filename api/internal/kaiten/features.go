package kaiten

import (
	"context"

	"github.com/kaitencloud/kaiten/api/internal/modules/features"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/changefeaturestage"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/createfeature"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/deletefeature"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/getfeature"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/linkfeaturetoentitlement"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/linkfeaturetoflag"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/linkfeaturetorelease"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/listfeaturehistory"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/listfeaturelinkedentitlements"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/listfeaturelinkedflags"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/listfeaturelinkedreleases"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/listfeatures"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/unlinkfeaturefromentitlement"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/unlinkfeaturefromflag"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/unlinkfeaturefromrelease"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/updatefeature"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	"github.com/kaitencloud/kaiten/api/internal/shared/pagination"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
)

// Features is the organization's feature catalogue: the capabilities of its
// product, their stage, their target, their tags and their history. Every
// edition has it; nothing gates it but the scope.
type Features struct{ uc *features.UseCases }

// Features returns the feature catalogue's surface.
func (k *Kaiten) Features() Features { return Features{uc: k.modules.Features} }

func (f Features) List(ctx context.Context, cl caller.OrganizationCaller, filter listfeatures.Filter, cursor string, limit int32) (pagination.Page[*schema.Feature], error) {
	if err := cl.Require(listfeatures.RequiredScope); err != nil {
		return pagination.Page[*schema.Feature]{}, err
	}
	return f.uc.ListFeatures.Execute(bindOrganization(ctx, cl), filter, cursor, limit)
}

func (f Features) Create(ctx context.Context, cl caller.OrganizationCaller, cmd *createfeature.Command) (*schema.Feature, error) {
	if err := cl.Require(createfeature.RequiredScope); err != nil {
		return nil, err
	}
	return f.uc.CreateFeature.Execute(bindOrganization(ctx, cl), cmd)
}

func (f Features) Get(ctx context.Context, cl caller.OrganizationCaller, slug string) (*schema.Feature, error) {
	if err := cl.Require(getfeature.RequiredScope); err != nil {
		return nil, err
	}
	return f.uc.GetFeature.Execute(bindOrganization(ctx, cl), slug)
}

func (f Features) Update(ctx context.Context, cl caller.OrganizationCaller, slug string, cmd *updatefeature.Command) (*schema.Feature, error) {
	if err := cl.Require(updatefeature.RequiredScope); err != nil {
		return nil, err
	}
	return f.uc.UpdateFeature.Execute(bindOrganization(ctx, cl), slug, cmd)
}

func (f Features) Delete(ctx context.Context, cl caller.OrganizationCaller, slug string) error {
	if err := cl.Require(deletefeature.RequiredScope); err != nil {
		return err
	}
	return f.uc.DeleteFeature.Execute(bindOrganization(ctx, cl), slug)
}

func (f Features) ChangeStage(ctx context.Context, cl caller.OrganizationCaller, slug string, cmd *changefeaturestage.Command) (*schema.FeatureStageChangeResult, error) {
	if err := cl.Require(changefeaturestage.RequiredScope); err != nil {
		return nil, err
	}
	// The move needs write:features alone; its warnings name deployment zones
	// only to a caller that may read them.
	zonesReadable := cl.Require(scope.Read(scope.DeploymentZones)) == nil
	return f.uc.ChangeFeatureStage.Execute(bindOrganization(ctx, cl), slug, cmd, zonesReadable)
}

func (f Features) ListHistory(ctx context.Context, cl caller.OrganizationCaller, slug, cursor string, limit int32) (pagination.Page[*schema.FeatureHistoryEntry], error) {
	if err := cl.Require(listfeaturehistory.RequiredScope); err != nil {
		return pagination.Page[*schema.FeatureHistoryEntry]{}, err
	}
	return f.uc.ListFeatureHistory.Execute(bindOrganization(ctx, cl), slug, cursor, limit)
}

func (f Features) LinkFlag(ctx context.Context, cl caller.OrganizationCaller, slug, flagSlug string, cmd *linkfeaturetoflag.Command) (*schema.FeatureFlagLink, error) {
	if err := cl.Require(linkfeaturetoflag.RequiredScope); err != nil {
		return nil, err
	}
	return f.uc.LinkFeatureToFlag.Execute(bindOrganization(ctx, cl), slug, flagSlug, cmd)
}

func (f Features) UnlinkFlag(ctx context.Context, cl caller.OrganizationCaller, slug, flagSlug string) error {
	if err := cl.Require(unlinkfeaturefromflag.RequiredScope); err != nil {
		return err
	}
	return f.uc.UnlinkFeatureFromFlag.Execute(bindOrganization(ctx, cl), slug, flagSlug)
}

func (f Features) ListLinkedFlags(ctx context.Context, cl caller.OrganizationCaller, slug string, includeEnded bool) ([]schema.FeatureFlagLink, error) {
	if err := cl.Require(listfeaturelinkedflags.RequiredScope); err != nil {
		return nil, err
	}
	return f.uc.ListFeatureLinkedFlags.Execute(bindOrganization(ctx, cl), slug, includeEnded)
}

func (f Features) LinkEntitlement(ctx context.Context, cl caller.OrganizationCaller, slug, entitlementSlug string) (*schema.FeatureEntitlementLink, error) {
	if err := cl.Require(linkfeaturetoentitlement.RequiredScope); err != nil {
		return nil, err
	}
	return f.uc.LinkFeatureToEntitlement.Execute(bindOrganization(ctx, cl), slug, entitlementSlug)
}

func (f Features) UnlinkEntitlement(ctx context.Context, cl caller.OrganizationCaller, slug, entitlementSlug string) error {
	if err := cl.Require(unlinkfeaturefromentitlement.RequiredScope); err != nil {
		return err
	}
	return f.uc.UnlinkFeatureFromEntitlement.Execute(bindOrganization(ctx, cl), slug, entitlementSlug)
}

func (f Features) ListLinkedEntitlements(ctx context.Context, cl caller.OrganizationCaller, slug string, includeEnded bool) ([]schema.FeatureEntitlementLink, error) {
	if err := cl.Require(listfeaturelinkedentitlements.RequiredScope); err != nil {
		return nil, err
	}
	return f.uc.ListFeatureLinkedEntitlements.Execute(bindOrganization(ctx, cl), slug, includeEnded)
}

func (f Features) LinkRelease(ctx context.Context, cl caller.OrganizationCaller, slug, releaseSlug string) (*schema.FeatureReleaseLink, error) {
	if err := cl.Require(linkfeaturetorelease.RequiredScope); err != nil {
		return nil, err
	}
	return f.uc.LinkFeatureToRelease.Execute(bindOrganization(ctx, cl), slug, releaseSlug)
}

func (f Features) UnlinkRelease(ctx context.Context, cl caller.OrganizationCaller, slug, releaseSlug string) error {
	if err := cl.Require(unlinkfeaturefromrelease.RequiredScope); err != nil {
		return err
	}
	return f.uc.UnlinkFeatureFromRelease.Execute(bindOrganization(ctx, cl), slug, releaseSlug)
}

func (f Features) ListLinkedReleases(ctx context.Context, cl caller.OrganizationCaller, slug string, includeEnded bool) ([]schema.FeatureReleaseLink, error) {
	if err := cl.Require(listfeaturelinkedreleases.RequiredScope); err != nil {
		return nil, err
	}
	return f.uc.ListFeatureLinkedReleases.Execute(bindOrganization(ctx, cl), slug, includeEnded)
}
