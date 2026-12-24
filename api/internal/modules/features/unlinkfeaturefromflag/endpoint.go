package unlinkfeaturefromflag

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	kaitenhuma "github.com/kaitencloud/kaiten/api/internal/infrastructure/http/huma"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
)

// FlagUnlinker is the one facade method this operation calls.
type FlagUnlinker interface {
	UnlinkFlag(ctx context.Context, cl caller.OrganizationCaller, slug, flagSlug string) error
}

type Request struct {
	FeatureSlug     string `path:"featureSlug" doc:"Feature slug" example:"csv-export"`
	FeatureFlagSlug string `path:"featureFlagSlug" doc:"Feature flag slug" example:"new-dashboard"`
}

func RegisterEndpoint(api huma.API, app FlagUnlinker) {
	kaitenhuma.RegisterScoped(api, huma.Operation{
		OperationID: "unlinkFeatureFromFlag",
		Method:      http.MethodDelete,
		Path:        "/features/{featureSlug}/feature-flags/{featureFlagSlug}",
		Summary:     "Unlink a Feature from a feature flag",
		Description: "Ends the link of a Feature and a feature flag. The link is kept, with the flag's slug and name as they are " +
			"at that moment, and shows with includeEnded in listFeatureLinkedFlags. A pair that has no live link is 404 " +
			"UnlinkFeatureFromFlag.NotLinked. Records an UNLINKED entry in the Feature's history and emits " +
			"FEATURE_LINKED_FLAGS_CHANGED. The flag itself is left as it is.",
		Tags:          []string{"features"},
		DefaultStatus: http.StatusNoContent,
		// 404 NotFound is raised by the catalogue's Lock, which checkapierrors
		// does not follow.
		Errors: []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusUnprocessableEntity, http.StatusInternalServerError},
	}, RequiredScope, func(ctx context.Context, request *Request) (*struct{}, error) {
		cl, err := caller.Organization(ctx)
		if err != nil {
			return nil, err
		}
		if err := app.UnlinkFlag(ctx, cl, request.FeatureSlug, request.FeatureFlagSlug); err != nil {
			return nil, err
		}
		return nil, nil
	})
}
