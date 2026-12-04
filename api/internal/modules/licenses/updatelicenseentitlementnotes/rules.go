package updatelicenseentitlementnotes

import (
	"fmt"

	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// mark is one entry that marks its cell to decide, with what the server knows
// of the cell.
type mark struct {
	index           int
	entitlementSlug string
	// combined: the entitlement is the weighted sum of others and is never
	// granted, so there is nothing to decide.
	combined bool
	// granted: the version grants the entitlement, so the cell is decided.
	granted bool
}

// refuseMarks keeps the rules of "to decide", which a note's text does not
// have to follow:
//
//   - it exists on a DRAFT version only: a published or archived version sells
//     what it sells, and a mark there would describe nothing that can change;
//   - never on a combined entitlement, which no version grants;
//   - never on a cell the version grants: the grant is the decision.
//
// The first rule refuses the whole command; the other two list the entries
// they refuse, one entry of errors[] each, with the entitlement slug as value.
func refuseMarks(licenseSlug string, state schema.LifecycleState, marks []mark) error {
	if len(marks) == 0 {
		return nil
	}
	if state != schema.Draft {
		return kaitenerrors.UnprocessableEntity("UpdateLicenseEntitlementNotes.ToDecideOnDraftOnly",
			fmt.Sprintf("License %q is %s: only a draft has cells to decide. Its notes can still be written without the mark", licenseSlug, state))
	}

	var combined, granted []*kaitenerrors.ErrorDetail
	for _, m := range marks {
		detail := &kaitenerrors.ErrorDetail{Location: entryLocation(m.index, "toDecide"), Value: m.entitlementSlug}
		switch {
		case m.combined:
			detail.Message = "a combined entitlement is never granted, so it has nothing to decide"
			combined = append(combined, detail)
		case m.granted:
			detail.Message = "the version grants this entitlement"
			granted = append(granted, detail)
		}
	}
	if len(combined) > 0 {
		return kaitenerrors.UnprocessableEntityWithErrors("UpdateLicenseEntitlementNotes.EntitlementIsCombined",
			"a combined entitlement is never granted, so it cannot be marked to decide", combined...)
	}
	if len(granted) > 0 {
		return kaitenerrors.ConflictWithErrors("UpdateLicenseEntitlementNotes.EntitlementGranted",
			fmt.Sprintf("License %q grants an entitlement marked to decide: a grant decides its cell. Remove the grant first, or leave the cell unmarked", licenseSlug),
			granted...)
	}
	return nil
}
