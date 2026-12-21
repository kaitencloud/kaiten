package linkfeaturetoentitlement

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	kaitenhuma "github.com/kaitencloud/kaiten/api/internal/infrastructure/http/huma"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
)

// EntitlementLinker is the one facade method this operation calls.
type EntitlementLinker interface {
	LinkEntitlement(ctx context.Context, cl caller.OrganizationCaller, slug, entitlementSlug string) (*schema.FeatureEntitlementLink, error)
}

type Request struct {
	FeatureSlug     string `path:"featureSlug" doc:"Feature slug" example:"csv-export"`
	EntitlementSlug string `path:"entitlementSlug" doc:"Entitlement slug" example:"seats"`
}

type Response struct {
	Body *schema.FeatureEntitlementLink
}

func RegisterEndpoint(api huma.API, app EntitlementLinker) {
	kaitenhuma.RegisterScoped(api, huma.Operation{
		OperationID: "linkFeatureToEntitlement",
		Method:      http.MethodPut,
		Path:        "/features/{featureSlug}/entitlements/{entitlementSlug}",
		Summary:     "Link a Feature to an entitlement",
		Description: "Sets the link of a Feature and an entitlement of the organization. It has no body and repeating it is harmless: " +
			"a pair that is already linked answers 200 with the link as it is and writes nothing. An entitlement can be linked to " +
			"several Features, and a Feature to several entitlements. Every type of entitlement can be linked but a combined one " +
			"(usageSource COMBINED_USAGE), which is never granted: 422 LinkFeatureToEntitlement.EntitlementIsCombined. An AI credit " +
			"entitlement is refused as the entitlement routes refuse it while AI is off for the organization (403 AIUsage.Disabled). " +
			"Records an ENTITLEMENT_LINK entry, LINKED, in the Feature's history and emits FEATURE_LINKED_ENTITLEMENTS_CHANGED, " +
			"unless nothing changes. Needs write:features only: the response names the entitlement and its type.",
		Tags: []string{"features"},
		// 404 NotFound is raised by the catalogue's Lock, which checkapierrors
		// does not follow.
		Errors: []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusUnprocessableEntity, http.StatusInternalServerError},
	}, RequiredScope, func(ctx context.Context, request *Request) (*Response, error) {
		cl, err := caller.Organization(ctx)
		if err != nil {
			return nil, err
		}
		link, err := app.LinkEntitlement(ctx, cl, request.FeatureSlug, request.EntitlementSlug)
		if err != nil {
			return nil, err
		}
		return &Response{Body: link}, nil
	})
}
