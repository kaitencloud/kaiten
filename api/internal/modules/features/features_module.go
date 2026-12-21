// Package features is the feature catalogue: the capabilities of a vendor's
// product, each declared once at a stage of its lifecycle, with an optional
// target, flat tags, and a history of every change of stage and of target.
package features

import (
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/services"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/changefeaturestage"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/createfeature"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/deletefeature"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/getfeature"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/linkfeaturetoflag"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/listfeaturehistory"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/listfeaturelinkedflags"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/listfeatures"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/unlinkfeaturefromflag"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/updatefeature"
)

type UseCases struct {
	ListFeatures           *listfeatures.UseCase
	CreateFeature          *createfeature.UseCase
	GetFeature             *getfeature.UseCase
	UpdateFeature          *updatefeature.UseCase
	DeleteFeature          *deletefeature.UseCase
	ChangeFeatureStage     *changefeaturestage.UseCase
	ListFeatureHistory     *listfeaturehistory.UseCase
	LinkFeatureToFlag      *linkfeaturetoflag.UseCase
	UnlinkFeatureFromFlag  *unlinkfeaturefromflag.UseCase
	ListFeatureLinkedFlags *listfeaturelinkedflags.UseCase
}

// NewUseCases builds every Feature use case on one set of dependencies: the
// caller's identity and the unit of work. Nothing here touches the database,
// so the module builds with none, as cmd/docs does.
func NewUseCases(svc services.Container) *UseCases {
	deps := catalogue.Deps{UserProvider: svc.UserProvider, Uof: svc.Uof}
	return &UseCases{
		ListFeatures:           listfeatures.NewUseCase(deps),
		CreateFeature:          createfeature.NewUseCase(deps),
		GetFeature:             getfeature.NewUseCase(deps),
		UpdateFeature:          updatefeature.NewUseCase(deps),
		DeleteFeature:          deletefeature.NewUseCase(deps),
		ChangeFeatureStage:     changefeaturestage.NewUseCase(deps),
		ListFeatureHistory:     listfeaturehistory.NewUseCase(deps),
		LinkFeatureToFlag:      linkfeaturetoflag.NewUseCase(deps),
		UnlinkFeatureFromFlag:  unlinkfeaturefromflag.NewUseCase(deps),
		ListFeatureLinkedFlags: listfeaturelinkedflags.NewUseCase(deps),
	}
}
