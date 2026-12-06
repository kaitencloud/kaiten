package updatelicenseentitlementnotes

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	kaitenhuma "github.com/kaitencloud/kaiten/api/internal/infrastructure/http/huma"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
)

// Writer is the one facade method this operation calls. Declared here rather than
// imported: internal/kaiten holds this use case, so naming it would close a cycle.
type Writer interface {
	UpdateEntitlementNotes(
		ctx context.Context, cl caller.OrganizationCaller, licenseSlug string, cmd *Command,
	) ([]schema.LicenseEntitlementNote, error)
}

// MaxEntries is the most entries one write lists: the contract's maxItems.
const MaxEntries = 500

// maxBodyBytes is the most a body may weigh. huma's default, 1 MiB, refuses
// with a 413 bodies the contract accepts: MaxEntries entries of the longest
// slug and note, each character written as a JSON escape of a surrogate pair
// (12 bytes), weigh about 3.6 MB. 4 MiB holds them, and is what the server
// (fiber's default body limit) and the local proxy accept anyway.
const maxBodyBytes = 4 << 20

// LicenseEntitlementNoteChanges lists the cells whose note this write replaces.
type LicenseEntitlementNoteChanges struct {
	Entries []schema.LicenseEntitlementNoteEntry `json:"entries" maxItems:"500" nullable:"false" doc:"The notes to replace, one entry per entitlement, at most 500; an entitlement not listed keeps its note. A client with more splits them into several writes."`
}

type Request struct {
	LicenseSlug string `path:"licenseSlug" doc:"License version slug" example:"enterprise-license-v2"`
	Body        LicenseEntitlementNoteChanges
}

type Response struct {
	Body []schema.LicenseEntitlementNote `nullable:"false"`
}

func RegisterEndpoint(api huma.API, app Writer) {
	kaitenhuma.RegisterScoped(api, huma.Operation{
		OperationID:  "update-license-entitlement-notes",
		Method:       http.MethodPut,
		Path:         "/licenses/{licenseSlug}/entitlement-notes",
		Summary:      "Replace entitlement notes of a license version",
		Description:  "Replaces, in one transaction, the note of each entitlement listed: its text and whether the cell is to decide. An entry with an empty note that is not to decide removes the cell's note; an entitlement not listed keeps its own. Answers with every note of the version afterwards. A note's text may be written on a version in any state. To decide is refused on a version that is not a DRAFT (422 UpdateLicenseEntitlementNotes.ToDecideOnDraftOnly), on a combined entitlement (422 UpdateLicenseEntitlementNotes.EntitlementIsCombined) and on a cell the version grants (409 UpdateLicenseEntitlementNotes.EntitlementGranted), the refused entitlements listed in errors[]. Granting an entitlement clears its mark, and a version with a cell to decide is not published (409 PublishLicense.CellsToDecide). Each note is stored without its leading and trailing white space, so a note of white space only that is not to decide removes the cell's note; a note holding a NUL character is refused (422 UpdateLicenseEntitlementNotes.NulCharacterInNote), and so are entitlements the organization does not have (404 UpdateLicenseEntitlementNotes.EntitlementNotFound), each refused entry listed in errors[]. Writes no event and calls no webhook, and the write is not in the audit trail either.",
		Tags:         []string{"licenses"},
		MaxBodyBytes: maxBodyBytes,
		Errors:       []int{http.StatusBadRequest, http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusConflict, http.StatusRequestEntityTooLarge, http.StatusUnprocessableEntity, http.StatusInternalServerError},
	}, RequiredScope, func(ctx context.Context, request *Request) (*Response, error) {
		cl, err := caller.Organization(ctx)
		if err != nil {
			return nil, err
		}

		notes, err := app.UpdateEntitlementNotes(ctx, cl, request.LicenseSlug, &Command{Entries: request.Body.Entries})
		if err != nil {
			return nil, err
		}

		return &Response{Body: notes}, nil
	})
}
