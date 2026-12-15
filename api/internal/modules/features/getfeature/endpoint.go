package getfeature

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	kaitenhuma "github.com/kaitencloud/kaiten/api/internal/infrastructure/http/huma"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
)

// Getter is the one facade method this operation calls.
type Getter interface {
	Get(ctx context.Context, cl caller.OrganizationCaller, slug string) (*schema.Feature, error)
}

type Request struct {
	FeatureSlug string `path:"featureSlug" doc:"Feature slug" example:"csv-export"`
}

type Response struct{ Body *schema.Feature }

func RegisterEndpoint(api huma.API, app Getter) {
	kaitenhuma.RegisterScoped(api, huma.Operation{
		OperationID: "getFeature",
		Method:      http.MethodGet,
		Path:        "/features/{featureSlug}",
		Summary:     "Get a Feature",
		Description: "A Feature by its slug (404 GetFeature.NotFound).",
		Tags:        []string{"features"},
		// 404 is raised by the catalogue's Get, which checkapierrors does not
		// follow.
		Errors: []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusUnprocessableEntity, http.StatusInternalServerError},
	}, RequiredScope, func(ctx context.Context, request *Request) (*Response, error) {
		cl, err := caller.Organization(ctx)
		if err != nil {
			return nil, err
		}
		feature, err := app.Get(ctx, cl, request.FeatureSlug)
		if err != nil {
			return nil, err
		}
		return &Response{Body: feature}, nil
	})
}
