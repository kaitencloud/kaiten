package changefeaturestage

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	kaitenhuma "github.com/kaitencloud/kaiten/api/internal/infrastructure/http/huma"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
)

// StageChanger is the one facade method this operation calls.
type StageChanger interface {
	ChangeStage(ctx context.Context, cl caller.OrganizationCaller, slug string, cmd *Command) (*schema.FeatureStageChangeResult, error)
}

type Request struct {
	FeatureSlug string `path:"featureSlug" doc:"Feature slug" example:"csv-export"`
	Body        schema.FeatureStageChange
}

type Response struct {
	Body *schema.FeatureStageChangeResult
}

func RegisterEndpoint(api huma.API, app StageChanger) {
	kaitenhuma.RegisterScoped(api, huma.Operation{
		OperationID: "changeFeatureStage",
		Method:      http.MethodPost,
		Path:        "/features/{featureSlug}/change-stage",
		Summary:     "Change a Feature's stage",
		Description: "Moves a Feature to another stage, ARCHIVED included. No move is refused for a business reason, but a move to the " +
			"stage the Feature is at is (409 ChangeFeatureStage.AlreadyInStage). The body may name the Release the Feature came " +
			"with, a Release of the organization (404 ChangeFeatureStage.ReleaseNotFound), and a note. Naming the Release records " +
			"it in the STAGE entry alone: it is not recorded as a Release that carries the Feature, which linkFeatureToRelease does. " +
			"Records a STAGE entry in the Feature's history, dates stageSince with it, and emits FEATURE_STAGE_CHANGED; the target " +
			"is left as it is. Answers the Feature and warnings: what the move noticed without refusing it. A warning names deployment " +
			"zones only to a caller that holds read:deployment_zones.",
		Tags:     []string{"features"},
		Metadata: kaitenhuma.SchemaCodes(map[string]string{"body.note": "ChangeFeatureStage.InvalidNote"}),
		// 404 NotFound is raised by the catalogue's Lock, which checkapierrors
		// does not follow.
		Errors: []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusConflict, http.StatusUnprocessableEntity, http.StatusInternalServerError},
	}, RequiredScope, func(ctx context.Context, request *Request) (*Response, error) {
		cl, err := caller.Organization(ctx)
		if err != nil {
			return nil, err
		}
		result, err := app.ChangeStage(ctx, cl, request.FeatureSlug, &request.Body)
		if err != nil {
			return nil, err
		}
		return &Response{Body: result}, nil
	})
}
