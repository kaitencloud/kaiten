package releases

import (
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/services"
	"github.com/kaitencloud/kaiten/api/internal/modules/components/releaselink"
	featurelinks "github.com/kaitencloud/kaiten/api/internal/modules/features/links"
	"github.com/kaitencloud/kaiten/api/internal/modules/releases/createrelease"
	"github.com/kaitencloud/kaiten/api/internal/modules/releases/deleterelease"
	"github.com/kaitencloud/kaiten/api/internal/modules/releases/getrelease"
	"github.com/kaitencloud/kaiten/api/internal/modules/releases/getreleases"
	"github.com/kaitencloud/kaiten/api/internal/modules/releases/infrastructure/db"
)

// UseCases aggregates all use cases for the releases module.
// Each use case can also be used independently via its own NewUseCase function.
type UseCases struct {
	CreateRelease *createrelease.UseCase
	DeleteRelease *deleterelease.UseCase
	GetRelease    *getrelease.UseCase
	GetReleases   *getreleases.UseCase
}

// NewUseCases creates a new UseCases instance with all use cases initialized.
func NewUseCases(svc services.Container) *UseCases {
	queries := db.New(svc.Pool)
	return &UseCases{
		CreateRelease: createrelease.NewUseCase(createrelease.Deps{
			UserProvider:  svc.UserProvider,
			UsageReporter: svc.UsageReporter,
			Uof:           svc.Uof,
		}),
		DeleteRelease: deleterelease.NewUseCase(deleterelease.Deps{
			UserProvider:  svc.UserProvider,
			Uof:           svc.Uof,
			UsageReporter: svc.UsageReporter,
			// A Feature's entry naming the Release ends with it, in the
			// deletion's own transaction.
			Links: featurelinks.New(featurelinks.Deps{UserProvider: svc.UserProvider, Uof: svc.Uof}),
		}),
		GetRelease: getrelease.NewUseCase(getrelease.Deps{
			UserProvider:  svc.UserProvider,
			Queries:       queries,
			ComponentLink: releaselink.New(svc.Pool),
		}),
		GetReleases: getreleases.NewUseCase(getreleases.Deps{
			UserProvider:  svc.UserProvider,
			Queries:       queries,
			ComponentLink: releaselink.New(svc.Pool),
		}),
	}
}
