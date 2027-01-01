package listfeaturelinkedreleases

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	kaitenhuma "github.com/kaitencloud/kaiten/api/internal/infrastructure/http/huma"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
)

// LinkedReleasesLister is the one facade method this operation calls.
type LinkedReleasesLister interface {
	ListLinkedReleases(ctx context.Context, cl caller.OrganizationCaller, slug string, includeEnded bool) ([]schema.FeatureReleaseLink, error)
}

type Request struct {
	FeatureSlug  string `path:"featureSlug" doc:"Feature slug" example:"csv-export"`
	IncludeEnded bool   `query:"includeEnded" doc:"Also list the entries that have ended, after the live ones (default false)"`
}

type Response struct {
	Body []schema.FeatureReleaseLink `nullable:"false"`
}

func RegisterEndpoint(api huma.API, app LinkedReleasesLister) {
	kaitenhuma.RegisterScoped(api, huma.Operation{
		OperationID: "listFeatureLinkedReleases",
		Method:      http.MethodGet,
		Path:        "/features/{featureSlug}/releases",
		Summary:     "List the Releases named for a Feature",
		Description: "The Releases named as carrying the Feature: the live entries, by the date each Release was named, newest " +
			"first. With includeEnded the entries that have ended follow, in the same order: placed by when the Release was " +
			"named, not by when the entry ended. A Release named again after it was withdrawn has a new entry and the ended one " +
			"stays, so it is then listed more than once. A Release that is not listed is not known to lack the Feature, and one " +
			"that only a change of stage names is not listed. Not paginated. An unknown Feature is 404 " +
			"ListFeatureLinkedReleases.NotFound.",
		Tags: []string{"features"},
		// 404 is raised by the catalogue's Get, which checkapierrors does not
		// follow.
		Errors: []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusUnprocessableEntity, http.StatusInternalServerError},
	}, RequiredScope, func(ctx context.Context, request *Request) (*Response, error) {
		cl, err := caller.Organization(ctx)
		if err != nil {
			return nil, err
		}
		links, err := app.ListLinkedReleases(ctx, cl, request.FeatureSlug, request.IncludeEnded)
		if err != nil {
			return nil, err
		}
		return &Response{Body: links}, nil
	})
}
