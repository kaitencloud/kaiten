package linkfeaturetoflag

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	kaitenhuma "github.com/kaitencloud/kaiten/api/internal/infrastructure/http/huma"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
)

// FlagLinker is the one facade method this operation calls.
type FlagLinker interface {
	LinkFlag(ctx context.Context, cl caller.OrganizationCaller, slug, flagSlug string, cmd *Command) (*schema.FeatureFlagLink, error)
}

type Request struct {
	FeatureSlug     string `path:"featureSlug" doc:"Feature slug" example:"csv-export"`
	FeatureFlagSlug string `path:"featureFlagSlug" doc:"Feature flag slug" example:"new-dashboard"`
	// A pointer, so that the body can be left out: a link without a role.
	Body *Command
}

type Response struct {
	Body *schema.FeatureFlagLink
}

func RegisterEndpoint(api huma.API, app FlagLinker) {
	kaitenhuma.RegisterScoped(api, huma.Operation{
		OperationID: "linkFeatureToFlag",
		Method:      http.MethodPut,
		Path:        "/features/{featureSlug}/feature-flags/{featureFlagSlug}",
		Summary:     "Link a Feature to a feature flag",
		Description: "Sets the link of a Feature and a feature flag of the organization, with the role in the body when it has one. " +
			"Repeating it is harmless: a link that already exists with that role answers 200 and writes nothing. A link that exists " +
			"with another role, or without the role the body omits, takes the new one. A flag serves one Feature at a time: one linked to " +
			"another Feature is refused (409 LinkFeatureToFlag.FlagLinkedElsewhere, naming that Feature). A Feature can have several " +
			"flags. Records a FLAG_LINK entry in the Feature's history, LINKED or ROLE_CHANGED, and emits FEATURE_LINKED_FLAGS_CHANGED, " +
			"unless nothing changes. Needs write:features only: the response names the flag and its type.",
		Tags:     []string{"features"},
		Metadata: kaitenhuma.SchemaCodes(map[string]string{"body.role": "LinkFeatureToFlag.InvalidRole"}),
		// 404 NotFound is raised by the catalogue's Lock, which checkapierrors
		// does not follow.
		Errors: []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusConflict, http.StatusUnprocessableEntity, http.StatusInternalServerError},
	}, RequiredScope, func(ctx context.Context, request *Request) (*Response, error) {
		cl, err := caller.Organization(ctx)
		if err != nil {
			return nil, err
		}
		link, err := app.LinkFlag(ctx, cl, request.FeatureSlug, request.FeatureFlagSlug, request.Body)
		if err != nil {
			return nil, err
		}
		return &Response{Body: link}, nil
	})
}
