package createfeature

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	kaitenhuma "github.com/kaitencloud/kaiten/api/internal/infrastructure/http/huma"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
)

// Creator is the one facade method this operation calls.
type Creator interface {
	Create(ctx context.Context, cl caller.OrganizationCaller, cmd *Command) (*schema.Feature, error)
}

type Request struct {
	Body schema.Feature
}

type Response struct{ Body *schema.Feature }

func RegisterEndpoint(api huma.API, app Creator) {
	kaitenhuma.RegisterScoped(api, huma.Operation{
		OperationID: "createFeature",
		Method:      http.MethodPost,
		Path:        "/features",
		Summary:     "Create a Feature",
		Description: "Declares a Feature, at PLANNED unless the body names another stage. Its history opens with a STAGE entry from no stage to " +
			"that one and, when the body sets a target, a TARGET entry. The slug is unique in the organization " +
			"(409 CreateFeature.SlugConflict). Emits FEATURE_CREATED.",
		Tags:          []string{"features"},
		DefaultStatus: http.StatusCreated,
		// 422 is also CreateFeature.InvalidFeature, raised by the catalogue's
		// Prepare for a caller the schema does not check first.
		Errors: []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusConflict, http.StatusUnprocessableEntity, http.StatusInternalServerError},
	}, RequiredScope, func(ctx context.Context, request *Request) (*Response, error) {
		cl, err := caller.Organization(ctx)
		if err != nil {
			return nil, err
		}
		feature, err := app.Create(ctx, cl, &request.Body)
		if err != nil {
			return nil, err
		}
		return &Response{Body: feature}, nil
	})
}
