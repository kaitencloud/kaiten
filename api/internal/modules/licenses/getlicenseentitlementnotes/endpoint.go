package getlicenseentitlementnotes

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	kaitenhuma "github.com/kaitencloud/kaiten/api/internal/infrastructure/http/huma"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
)

// Lister is the one facade method this operation calls. Declared here rather than
// imported: internal/kaiten holds this use case, so naming it would close a cycle.
type Lister interface {
	ListEntitlementNotes(
		ctx context.Context, cl caller.OrganizationCaller, licenseSlug string,
	) ([]schema.LicenseEntitlementNote, error)
}

type Request struct {
	LicenseSlug string `path:"licenseSlug" doc:"License version slug" example:"enterprise-license-v2"`
}

type Response struct {
	Body []schema.LicenseEntitlementNote `nullable:"false"`
}

func RegisterEndpoint(api huma.API, app Lister) {
	kaitenhuma.RegisterScoped(api, huma.Operation{
		OperationID: "get-license-entitlement-notes",
		Method:      http.MethodGet,
		Path:        "/licenses/{licenseSlug}/entitlement-notes",
		Summary:     "Get the entitlement notes of a license version",
		Description: "The working notes on the cells of one license version, one per entitlement that has one, ordered by entitlement slug: a text, and whether the cell is still to decide. A note grants nothing and no instance reads it. Notes on AI credit entitlements are left out while AI is off for the organization, as their grants are.",
		Tags:        []string{"licenses"},
		Errors:      []int{http.StatusBadRequest, http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusInternalServerError},
	}, RequiredScope, func(ctx context.Context, request *Request) (*Response, error) {
		cl, err := caller.Organization(ctx)
		if err != nil {
			return nil, err
		}

		notes, err := app.ListEntitlementNotes(ctx, cl, request.LicenseSlug)
		if err != nil {
			return nil, err
		}

		return &Response{Body: notes}, nil
	})
}
