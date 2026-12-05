package updatelicenseentitlementnotes

import (
	"fmt"

	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// Command replaces the notes of the entitlements it lists on one version, and
// leaves every other entitlement's note as it is.
type Command struct {
	Entries []schema.LicenseEntitlementNoteEntry
}

// removes reports whether an entry clears its cell: no text and not to decide
// is no note at all.
func removes(entry schema.LicenseEntitlementNoteEntry) bool {
	return entry.Note == "" && !entry.ToDecide
}

// refuseDuplicates refuses a command that names one entitlement twice: each
// entry replaces its cell, so two of them would leave it to the order of the
// list.
func refuseDuplicates(entries []schema.LicenseEntitlementNoteEntry) error {
	first := make(map[string]int, len(entries))
	var details []*kaitenerrors.ErrorDetail
	for i, entry := range entries {
		if _, seen := first[entry.EntitlementSlug]; seen {
			details = append(details, &kaitenerrors.ErrorDetail{
				Message:  "this entitlement is already listed",
				Location: entryLocation(i, "entitlementSlug"),
				Value:    entry.EntitlementSlug,
			})
			continue
		}
		first[entry.EntitlementSlug] = i
	}
	if len(details) == 0 {
		return nil
	}
	return kaitenerrors.UnprocessableEntityWithErrors("UpdateLicenseEntitlementNotes.DuplicateEntitlement",
		"an entitlement is listed more than once: list each one once", details...)
}

func entryLocation(index int, field string) string {
	return fmt.Sprintf("body.entries[%d].%s", index, field)
}
