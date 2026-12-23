// Package features is the feature catalogue: the capabilities of a vendor's
// product, each declared once at a stage of its lifecycle, with an optional
// target, flat tags, its links to feature flags and to entitlements, the
// Releases named as carrying it, and a history of every change of stage, of
// target, of those links and of those Releases.
package features

import (
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/services"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/catalogue"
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
	"github.com/kaitencloud/kaiten/api/internal/modules/features/unlinkfeaturefromentitlement"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/unlinkfeaturefromflag"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/unlinkfeaturefromrelease"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/updatefeature"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage"
)

type UseCases struct {
	ListFeatures                  *listfeatures.UseCase
	CreateFeature                 *createfeature.UseCase
	GetFeature                    *getfeature.UseCase
	UpdateFeature                 *updatefeature.UseCase
	DeleteFeature                 *deletefeature.UseCase
	ChangeFeatureStage            *changefeaturestage.UseCase
	ListFeatureHistory            *listfeaturehistory.UseCase
	LinkFeatureToFlag             *linkfeaturetoflag.UseCase
	UnlinkFeatureFromFlag         *unlinkfeaturefromflag.UseCase
	ListFeatureLinkedFlags        *listfeaturelinkedflags.UseCase
	LinkFeatureToEntitlement      *linkfeaturetoentitlement.UseCase
	UnlinkFeatureFromEntitlement  *unlinkfeaturefromentitlement.UseCase
	ListFeatureLinkedEntitlements *listfeaturelinkedentitlements.UseCase
	LinkFeatureToRelease          *linkfeaturetorelease.UseCase
	UnlinkFeatureFromRelease      *unlinkfeaturefromrelease.UseCase
	ListFeatureLinkedReleases     *listfeaturelinkedreleases.UseCase
}

// NewUseCases builds every Feature use case on one set of dependencies: the
// caller's identity, the unit of work and the AI policy that decides which
// entitlements can be linked. Nothing here touches the database, so the module
// builds with none, as cmd/docs does.
func NewUseCases(svc services.Container) *UseCases {
	deps := catalogue.Deps{UserProvider: svc.UserProvider, Uof: svc.Uof, AIPolicy: aiusage.Policy{Flags: svc.PlatformFlags}}
	return &UseCases{
		ListFeatures:                  listfeatures.NewUseCase(deps),
		CreateFeature:                 createfeature.NewUseCase(deps),
		GetFeature:                    getfeature.NewUseCase(deps),
		UpdateFeature:                 updatefeature.NewUseCase(deps),
		DeleteFeature:                 deletefeature.NewUseCase(deps),
		ChangeFeatureStage:            changefeaturestage.NewUseCase(deps),
		ListFeatureHistory:            listfeaturehistory.NewUseCase(deps),
		LinkFeatureToFlag:             linkfeaturetoflag.NewUseCase(deps),
		UnlinkFeatureFromFlag:         unlinkfeaturefromflag.NewUseCase(deps),
		ListFeatureLinkedFlags:        listfeaturelinkedflags.NewUseCase(deps),
		LinkFeatureToEntitlement:      linkfeaturetoentitlement.NewUseCase(deps),
		UnlinkFeatureFromEntitlement:  unlinkfeaturefromentitlement.NewUseCase(deps),
		ListFeatureLinkedEntitlements: listfeaturelinkedentitlements.NewUseCase(deps),
		LinkFeatureToRelease:          linkfeaturetorelease.NewUseCase(deps),
		UnlinkFeatureFromRelease:      unlinkfeaturefromrelease.NewUseCase(deps),
		ListFeatureLinkedReleases:     listfeaturelinkedreleases.NewUseCase(deps),
	}
}
