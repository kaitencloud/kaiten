package listfeatures

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	kaitenhuma "github.com/kaitencloud/kaiten/api/internal/infrastructure/http/huma"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	"github.com/kaitencloud/kaiten/api/internal/shared/pagination"
)

// Lister is the one facade method this operation calls. Declared here rather
// than imported: internal/kaiten holds this use case, so naming it would
// close a cycle.
type Lister interface {
	List(ctx context.Context, cl caller.OrganizationCaller, filter Filter, cursor string, limit int32) (pagination.Page[*schema.Feature], error)
}

type Request struct {
	// Repeated rather than comma-separated (`explode`), which is how generated
	// clients send an array by default.
	Stages []string `query:"stage,explode" enum:"PLANNED,ALPHA,BETA,GA,DEPRECATED,ARCHIVED" doc:"Only the Features at one of these stages; repeat the parameter for several (default: every stage, ARCHIVED included)"`
	// The bounds of a Feature's tags: a value no Feature can carry, a NUL
	// byte above all, which Postgres answers with an error, is refused (422)
	// before the query.
	Tags []string `query:"tag,explode" maxItems:"20" maxLength:"50" pattern:"^[a-z0-9]+(-[a-z0-9]+)*$" doc:"Only the Features carrying every one of these tags; repeat the parameter for several (at most 20). Each value has the form of a Feature's tag."`
	// The three filters take a slug with the pattern and the bounds the slug
	// member of a feature flag, of an entitlement and of a Release has.
	Flag        string `query:"flag" minLength:"2" maxLength:"100" pattern:"^[a-z0-9][a-z0-9-]*[a-z0-9]$" example:"new-dashboard" doc:"Only the Features with a live link to the feature flag of this slug. A slug no feature flag has narrows the list to nothing: an empty page, not a 404."`
	Entitlement string `query:"entitlement" minLength:"2" maxLength:"100" pattern:"^[a-z0-9][a-z0-9-]*[a-z0-9]$" example:"seats" doc:"Only the Features with a live link to the entitlement of this slug. A slug no entitlement has narrows the list to nothing: an empty page, not a 404."`
	Release     string `query:"release" minLength:"2" maxLength:"100" pattern:"^[a-z0-9][a-z0-9-]*[a-z0-9]$" example:"v2-4-0" doc:"Only the Features with a live link to the Release of this slug. A Release that only a change of stage names does not count. A slug no Release has narrows the list to nothing: an empty page, not a 404."`
	Cursor      string `query:"cursor" doc:"Opaque pagination cursor from a previous response's nextCursor"`
	Limit       int32  `query:"limit" default:"50" minimum:"1" maximum:"200" doc:"Maximum number of entries to return (default 50, max 200)"`
}

type Response struct {
	Body pagination.Page[*schema.Feature]
}

func RegisterEndpoint(api huma.API, app Lister) {
	kaitenhuma.RegisterScoped(api, huma.Operation{
		OperationID: "listFeatures",
		Method:      http.MethodGet,
		Path:        "/features",
		Summary:     "List Features",
		Description: "The organization's Features, newest first. Every stage is listed, ARCHIVED included, unless stage narrows the list; " +
			"tag keeps the Features carrying every tag given; flag, entitlement and release keep the Features with a live link to the " +
			"feature flag, to the entitlement, and to the Release, of that slug (an ended link does not count, nor does a Release that " +
			"only a change of stage names, and a slug nothing has gives an empty page). " +
			"Every filter given must hold. A cursor is refused (400 ListFeatures.InvalidCursor) when it does not " +
			"decode to a position in this list: a creation date and a Feature id, both set.",
		Tags: []string{"features"},
		// 400 is ListFeatures.InvalidCursor, raised by pagination.ParseKeyset
		// for a cursor that does not decode and by the use case for one that
		// decodes to no position.
		Errors: []int{http.StatusBadRequest, http.StatusUnauthorized, http.StatusForbidden, http.StatusUnprocessableEntity, http.StatusInternalServerError},
	}, RequiredScope, func(ctx context.Context, request *Request) (*Response, error) {
		cl, err := caller.Organization(ctx)
		if err != nil {
			return nil, err
		}
		page, err := app.List(ctx, cl, Filter{Stages: request.Stages, Tags: request.Tags, Flag: request.Flag, Entitlement: request.Entitlement, Release: request.Release}, request.Cursor, request.Limit)
		if err != nil {
			return nil, err
		}
		return &Response{Body: page}, nil
	})
}
