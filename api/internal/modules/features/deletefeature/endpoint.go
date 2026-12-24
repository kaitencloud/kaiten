package deletefeature

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	kaitenhuma "github.com/kaitencloud/kaiten/api/internal/infrastructure/http/huma"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
)

// Deleter is the one facade method this operation calls.
type Deleter interface {
	Delete(ctx context.Context, cl caller.OrganizationCaller, slug string) error
}

type Request struct {
	FeatureSlug string `path:"featureSlug" doc:"Feature slug" example:"csv-export"`
}

func RegisterEndpoint(api huma.API, app Deleter) {
	kaitenhuma.RegisterScoped(api, huma.Operation{
		OperationID: "deleteFeature",
		Method:      http.MethodDelete,
		Path:        "/features/{featureSlug}",
		Summary:     "Delete a Feature",
		Description: "Deletes a Feature that never left PLANNED, with its history, its links and the record of the Releases " +
			"named for it (the Releases themselves stay), and frees its slug. One that has is history " +
			"(409 DeleteFeature.LeftPlanned): archive it instead, by changing its stage to ARCHIVED. The Feature's deletable " +
			"says which applies. Emits FEATURE_DELETED.",
		Tags:          []string{"features"},
		DefaultStatus: http.StatusNoContent,
		// 404 is raised by the catalogue's LockForDelete, which checkapierrors
		// does not follow.
		Errors: []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusConflict, http.StatusUnprocessableEntity, http.StatusInternalServerError},
	}, RequiredScope, func(ctx context.Context, request *Request) (*struct{}, error) {
		cl, err := caller.Organization(ctx)
		if err != nil {
			return nil, err
		}
		if err := app.Delete(ctx, cl, request.FeatureSlug); err != nil {
			return nil, err
		}
		return nil, nil
	})
}
