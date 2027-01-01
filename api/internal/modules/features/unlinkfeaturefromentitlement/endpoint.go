package unlinkfeaturefromentitlement

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	kaitenhuma "github.com/kaitencloud/kaiten/api/internal/infrastructure/http/huma"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
)

// EntitlementUnlinker is the one facade method this operation calls.
type EntitlementUnlinker interface {
	UnlinkEntitlement(ctx context.Context, cl caller.OrganizationCaller, slug, entitlementSlug string) error
}

type Request struct {
	FeatureSlug     string `path:"featureSlug" doc:"Feature slug" example:"csv-export"`
	EntitlementSlug string `path:"entitlementSlug" doc:"Entitlement slug" example:"seats"`
}

func RegisterEndpoint(api huma.API, app EntitlementUnlinker) {
	kaitenhuma.RegisterScoped(api, huma.Operation{
		OperationID: "unlinkFeatureFromEntitlement",
		Method:      http.MethodDelete,
		Path:        "/features/{featureSlug}/entitlements/{entitlementSlug}",
		Summary:     "Unlink a Feature from an entitlement",
		Description: "Ends the link of a Feature and an entitlement. The link is kept, with the entitlement's slug and name as they " +
			"are at that moment, and shows with includeEnded in listFeatureLinkedEntitlements. A pair that has no live link is 404 " +
			"UnlinkFeatureFromEntitlement.NotLinked. An AI credit entitlement is refused as the entitlement routes refuse it while AI " +
			"is off for the organization (403 AIUsage.Disabled). Records an UNLINKED entry in the Feature's history and emits " +
			"FEATURE_LINKED_ENTITLEMENTS_CHANGED. The entitlement itself is left as it is, and so are its links to other Features.",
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
		if err := app.UnlinkEntitlement(ctx, cl, request.FeatureSlug, request.EntitlementSlug); err != nil {
			return nil, err
		}
		return nil, nil
	})
}
