package unlinkfeaturefromrelease

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	kaitenhuma "github.com/kaitencloud/kaiten/api/internal/infrastructure/http/huma"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
)

// ReleaseUnlinker is the one facade method this operation calls.
type ReleaseUnlinker interface {
	UnlinkRelease(ctx context.Context, cl caller.OrganizationCaller, slug, releaseSlug string) error
}

type Request struct {
	FeatureSlug string `path:"featureSlug" doc:"Feature slug" example:"csv-export"`
	ReleaseSlug string `path:"releaseSlug" doc:"Release slug" example:"v2-4-0"`
}

func RegisterEndpoint(api huma.API, app ReleaseUnlinker) {
	kaitenhuma.RegisterScoped(api, huma.Operation{
		OperationID: "unlinkFeatureFromRelease",
		Method:      http.MethodDelete,
		Path:        "/features/{featureSlug}/releases/{releaseSlug}",
		Summary:     "Withdraw a Release named for a Feature",
		Description: "Ends the entry that names the Release for the Feature. This corrects the record: it does not say that " +
			"the Feature left the Release. The entry is kept, with the Release's slug and version, and shows with includeEnded in " +
			"listFeatureLinkedReleases. A pair that has no live entry is 404 UnlinkFeatureFromRelease.NotLinked. Records a " +
			"CARRIED entry, UNLINKED, in the Feature's history and emits FEATURE_CARRIED_CHANGED. The Release itself is left as " +
			"it is, and so are the other Features it is named for.",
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
		if err := app.UnlinkRelease(ctx, cl, request.FeatureSlug, request.ReleaseSlug); err != nil {
			return nil, err
		}
		return nil, nil
	})
}
