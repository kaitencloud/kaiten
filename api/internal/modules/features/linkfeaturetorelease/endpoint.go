package linkfeaturetorelease

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	kaitenhuma "github.com/kaitencloud/kaiten/api/internal/infrastructure/http/huma"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
)

// ReleaseLinker is the one facade method this operation calls.
type ReleaseLinker interface {
	LinkRelease(ctx context.Context, cl caller.OrganizationCaller, slug, releaseSlug string) (*schema.FeatureReleaseLink, error)
}

type Request struct {
	FeatureSlug string `path:"featureSlug" doc:"Feature slug" example:"csv-export"`
	ReleaseSlug string `path:"releaseSlug" doc:"Release slug" example:"v2-4-0"`
}

type Response struct {
	Body *schema.FeatureReleaseLink
}

func RegisterEndpoint(api huma.API, app ReleaseLinker) {
	kaitenhuma.RegisterScoped(api, huma.Operation{
		OperationID: "linkFeatureToRelease",
		Method:      http.MethodPut,
		Path:        "/features/{featureSlug}/releases/{releaseSlug}",
		Summary:     "Name a Release that carries a Feature",
		Description: "Records that a Release of the organization carries the Feature. It has no body and repeating it is " +
			"harmless: a pair that is already recorded answers 200 with the entry as it is and writes nothing. An entry speaks " +
			"of one Release alone: nothing is concluded for a later one, and a Release that is not named is not known to lack " +
			"the Feature. A Release can be named for several Features. Nothing is written on the Release. Records a CARRIED " +
			"entry, LINKED, in the Feature's history and emits FEATURE_CARRIED_CHANGED, unless nothing changes. Needs " +
			"write:features only: the response names the Release and its version.",
		Tags: []string{"features"},
		// 404 NotFound is raised by the catalogue's Lock, which checkapierrors
		// does not follow.
		Errors: []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusUnprocessableEntity, http.StatusInternalServerError},
	}, RequiredScope, func(ctx context.Context, request *Request) (*Response, error) {
		cl, err := caller.Organization(ctx)
		if err != nil {
			return nil, err
		}
		link, err := app.LinkRelease(ctx, cl, request.FeatureSlug, request.ReleaseSlug)
		if err != nil {
			return nil, err
		}
		return &Response{Body: link}, nil
	})
}
