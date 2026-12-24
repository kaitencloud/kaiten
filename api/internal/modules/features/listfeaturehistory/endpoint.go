package listfeaturehistory

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	kaitenhuma "github.com/kaitencloud/kaiten/api/internal/infrastructure/http/huma"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	"github.com/kaitencloud/kaiten/api/internal/shared/pagination"
)

// HistoryLister is the one facade method this operation calls.
type HistoryLister interface {
	ListHistory(ctx context.Context, cl caller.OrganizationCaller, slug, cursor string, limit int32) (pagination.Page[*schema.FeatureHistoryEntry], error)
}

type Request struct {
	FeatureSlug string `path:"featureSlug" doc:"Feature slug" example:"csv-export"`
	Cursor      string `query:"cursor" doc:"Opaque pagination cursor from a previous response's nextCursor"`
	Limit       int32  `query:"limit" default:"50" minimum:"1" maximum:"200" doc:"Maximum number of entries to return (default 50, max 200)"`
}

type Response struct {
	Body pagination.Page[*schema.FeatureHistoryEntry]
}

func RegisterEndpoint(api huma.API, app HistoryLister) {
	kaitenhuma.RegisterScoped(api, huma.Operation{
		OperationID: "listFeatureHistory",
		Method:      http.MethodGet,
		Path:        "/features/{featureSlug}/history",
		Summary:     "List a Feature's history",
		Description: "Every dated fact about a Feature, newest first in the order they were recorded: each change of stage (STAGE) " +
			"and of target (TARGET), with who made it and when, from the entries that opened it at its creation. It also holds " +
			"each feature flag linked, unlinked, deleted while linked or given another role (FLAG_LINK), each entitlement " +
			"linked, unlinked or deleted while linked (ENTITLEMENT_LINK), and each Release named as carrying the Feature, " +
			"withdrawn, or deleted while named (CARRIED). The history " +
			"is never edited and has no retention. An unknown Feature is 404 ListFeatureHistory.NotFound. A cursor is refused " +
			"(400 ListFeatureHistory.InvalidCursor) when it does not decode, names no entry, or names an entry that is not in " +
			"this Feature's history, as another Feature's cursor does.",
		Tags: []string{"features"},
		// 404 is raised by the catalogue's Get, which checkapierrors does not
		// follow; 400 is the use case's InvalidCursor.
		Errors: []int{http.StatusBadRequest, http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusUnprocessableEntity, http.StatusInternalServerError},
	}, RequiredScope, func(ctx context.Context, request *Request) (*Response, error) {
		cl, err := caller.Organization(ctx)
		if err != nil {
			return nil, err
		}
		page, err := app.ListHistory(ctx, cl, request.FeatureSlug, request.Cursor, request.Limit)
		if err != nil {
			return nil, err
		}
		return &Response{Body: page}, nil
	})
}
