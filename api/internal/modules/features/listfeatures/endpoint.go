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
	Tags   []string `query:"tag,explode" doc:"Only the Features carrying every one of these tags; repeat the parameter for several"`
	Cursor string   `query:"cursor" doc:"Opaque pagination cursor from a previous response's nextCursor"`
	Limit  int32    `query:"limit" minimum:"1" maximum:"200" doc:"Maximum number of entries to return (default 50, max 200)"`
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
			"tag keeps the Features carrying every tag given. A cursor this list did not issue is refused (400 ListFeatures.InvalidCursor).",
		Tags: []string{"features"},
		// 400 is ListFeatures.InvalidCursor, which pagination.ParseKeyset
		// raises and checkapierrors does not follow.
		Errors: []int{http.StatusBadRequest, http.StatusUnauthorized, http.StatusForbidden, http.StatusUnprocessableEntity, http.StatusInternalServerError},
	}, RequiredScope, func(ctx context.Context, request *Request) (*Response, error) {
		cl, err := caller.Organization(ctx)
		if err != nil {
			return nil, err
		}
		page, err := app.List(ctx, cl, Filter{Stages: request.Stages, Tags: request.Tags}, request.Cursor, request.Limit)
		if err != nil {
			return nil, err
		}
		return &Response{Body: page}, nil
	})
}
