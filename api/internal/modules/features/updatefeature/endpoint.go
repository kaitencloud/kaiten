package updatefeature

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	kaitenhuma "github.com/kaitencloud/kaiten/api/internal/infrastructure/http/huma"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
)

// Updater is the one facade method this operation calls.
type Updater interface {
	Update(ctx context.Context, cl caller.OrganizationCaller, slug string, cmd *Command) (*schema.Feature, error)
}

type Request struct {
	FeatureSlug string `path:"featureSlug" doc:"Feature slug" example:"csv-export"`
	Body        schema.Feature
}

type Response struct{ Body *schema.Feature }

func RegisterEndpoint(api huma.API, app Updater) {
	kaitenhuma.RegisterScoped(api, huma.Operation{
		OperationID: "updateFeature",
		Method:      http.MethodPut,
		Path:        "/features/{featureSlug}",
		Summary:     "Update a Feature",
		Description: "Replaces a Feature's name, description, tags and target with the body's: a member the body omits is cleared. " +
			"The slug cannot change (422 UpdateFeature.ImmutableSlug), nor the stage, which only changeFeatureStage moves: the body " +
			"may omit it or repeat the stored one (422 UpdateFeature.StageNotSettable). A change of name, description or tags emits " +
			"FEATURE_UPDATED; a change of target is recorded in the Feature's history (a TARGET entry) and emits FEATURE_TARGET_CHANGED. " +
			"A body that changes nothing writes nothing.",
		Tags: []string{"features"},
		// 404 is raised by the catalogue's Lock, which checkapierrors does not
		// follow; 422 is also UpdateFeature.InvalidFeature, raised by the
		// catalogue's Prepare for a caller the schema does not check first.
		Errors: []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusUnprocessableEntity, http.StatusInternalServerError},
	}, RequiredScope, func(ctx context.Context, request *Request) (*Response, error) {
		cl, err := caller.Organization(ctx)
		if err != nil {
			return nil, err
		}
		feature, err := app.Update(ctx, cl, request.FeatureSlug, &request.Body)
		if err != nil {
			return nil, err
		}
		return &Response{Body: feature}, nil
	})
}
