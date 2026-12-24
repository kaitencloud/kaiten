package listfeaturelinkedflags

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	kaitenhuma "github.com/kaitencloud/kaiten/api/internal/infrastructure/http/huma"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
)

// LinkedFlagsLister is the one facade method this operation calls.
type LinkedFlagsLister interface {
	ListLinkedFlags(ctx context.Context, cl caller.OrganizationCaller, slug string, includeEnded bool) ([]schema.FeatureFlagLink, error)
}

type Request struct {
	FeatureSlug  string `path:"featureSlug" doc:"Feature slug" example:"csv-export"`
	IncludeEnded bool   `query:"includeEnded" doc:"Also list the links that have ended, after the live ones (default false)"`
}

type Response struct {
	Body []schema.FeatureFlagLink `nullable:"false"`
}

func RegisterEndpoint(api huma.API, app LinkedFlagsLister) {
	kaitenhuma.RegisterScoped(api, huma.Operation{
		OperationID: "listFeatureLinkedFlags",
		Method:      http.MethodGet,
		Path:        "/features/{featureSlug}/feature-flags",
		Summary:     "List the feature flags a Feature is linked to",
		Description: "The Feature's live links to feature flags, newest first. With includeEnded the links that have ended " +
			"follow, newest first: an unlinked flag, or one deleted while linked, as the slug and name it had when the link ended. " +
			"Not paginated. An unknown Feature is 404 ListFeatureLinkedFlags.NotFound.",
		Tags: []string{"features"},
		// 404 is raised by the catalogue's Get, which checkapierrors does not
		// follow.
		Errors: []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusUnprocessableEntity, http.StatusInternalServerError},
	}, RequiredScope, func(ctx context.Context, request *Request) (*Response, error) {
		cl, err := caller.Organization(ctx)
		if err != nil {
			return nil, err
		}
		links, err := app.ListLinkedFlags(ctx, cl, request.FeatureSlug, request.IncludeEnded)
		if err != nil {
			return nil, err
		}
		return &Response{Body: links}, nil
	})
}
