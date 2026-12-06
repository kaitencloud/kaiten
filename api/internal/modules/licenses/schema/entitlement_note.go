package schema

import (
	"time"

	shared "github.com/kaitencloud/kaiten/api/internal/shared/user"
)

// EntitlementNoteMaxLength is the most characters a note holds: the
// API's maxLength and the table's CHECK.
const EntitlementNoteMaxLength = 500

// LicenseEntitlementNote is a working note on one cell of a licence version --
// the version and one entitlement -- for whoever designs the catalogue: a text,
// and whether the cell is still to decide. It sits beside the grant and grants
// nothing: no instance reads it, no event carries it.
//
// To decide exists on a DRAFT version only, never beside a grant (a new grant
// clears it), and a version with a cell to decide is not published.
type LicenseEntitlementNote struct {
	EntitlementSlug string      `json:"entitlementSlug" example:"premium-support" doc:"Slug of the entitlement the note is about"`
	Note            string      `json:"note" maxLength:"500" example:"Ask sales whether this tier keeps priority support" doc:"The note's text, at most 500 characters; empty when the cell is only marked to decide"`
	ToDecide        bool        `json:"toDecide" example:"false" doc:"Whether the cell is still to decide: whether the version grants the entitlement, and with which value, is open. Only on a DRAFT version, and never on a cell the version grants."`
	CreatedBy       shared.User `json:"createdBy" doc:"Who first wrote a note on this cell"`
	CreatedAt       time.Time   `json:"createdAt" example:"2026-12-01T12:00:00Z" doc:"When a note was first written on this cell"`
	UpdatedBy       shared.User `json:"updatedBy" doc:"Who last changed the note or its mark, a new grant clearing the mark included"`
	UpdatedAt       time.Time   `json:"updatedAt" example:"2026-12-02T12:00:00Z" doc:"When the note or its mark last changed"`
}

// LicenseEntitlementNoteEntry replaces the note of one entitlement on a version.
// Both fields are required: an entry says what the cell holds afterwards. An
// entry with an empty note that is not to decide removes the cell's note.
type LicenseEntitlementNoteEntry struct {
	EntitlementSlug string `json:"entitlementSlug" minLength:"1" maxLength:"100" example:"premium-support" doc:"Slug of the entitlement whose note this replaces"`
	Note            string `json:"note" maxLength:"500" example:"Ask sales whether this tier keeps priority support" doc:"The note's text, at most 500 characters as sent; empty for none. Stored without its leading and trailing white space, so white space only is none too. A NUL character is refused."`
	ToDecide        bool   `json:"toDecide" example:"false" doc:"Mark the cell to decide. Refused on a version that is not a DRAFT (UpdateLicenseEntitlementNotes.ToDecideOnDraftOnly), on a cell the version grants (UpdateLicenseEntitlementNotes.EntitlementGranted) and on a combined entitlement, which is never granted (UpdateLicenseEntitlementNotes.EntitlementIsCombined)."`
}
