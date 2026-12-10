package updatelicenseentitlementnotes

import (
	"fmt"
	"strings"
	"unicode"

	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// Command replaces the notes of the entitlements it lists on one version, and
// leaves every other entitlement's note as it is.
type Command struct {
	Entries []schema.LicenseEntitlementNoteEntry
}

// removes reports whether an entry clears its cell: no text and not to decide
// is no note at all. It reads an entry whose note trimNotes has trimmed, so a
// note of white space only is no text either.
func removes(entry schema.LicenseEntitlementNoteEntry) bool {
	return entry.Note == "" && !entry.ToDecide
}

// trimNotes is the entries with each note's leading and trailing white space
// removed: what is stored, and what decides whether an entry removes its cell.
// The contract's maxLength counts the text as sent, before this.
func trimNotes(entries []schema.LicenseEntitlementNoteEntry) []schema.LicenseEntitlementNoteEntry {
	trimmed := make([]schema.LicenseEntitlementNoteEntry, len(entries))
	for i, entry := range entries {
		entry.Note = strings.TrimFunc(entry.Note, isTrimmedSpace)
		trimmed[i] = entry
	}
	return trimmed
}

// isTrimmedSpace is the white space JavaScript's String.prototype.trim
// removes, which is what the console trims a note with before comparing it
// and sending it: Unicode white space (unicode.IsSpace) without NEXT LINE
// (U+0085), with the BYTE ORDER MARK (U+FEFF). The two agree, so a note the
// console shows as empty is never stored with a text.
func isTrimmedSpace(r rune) bool {
	return r == '\uFEFF' || (unicode.IsSpace(r) && r != '\u0085')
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

// refuseNulCharacters refuses a note holding a NUL character (U+0000): the
// JSON decoder accepts it, and the database stores no NUL in a text. Each
// such entry is listed at its note, with its entitlement slug as the value.
func refuseNulCharacters(entries []schema.LicenseEntitlementNoteEntry) error {
	var details []*kaitenerrors.ErrorDetail
	for i, entry := range entries {
		if strings.ContainsRune(entry.Note, 0) {
			details = append(details, &kaitenerrors.ErrorDetail{
				Message:  "a note cannot hold a NUL character (U+0000)",
				Location: entryLocation(i, "note"),
				Value:    entry.EntitlementSlug,
			})
		}
	}
	if len(details) == 0 {
		return nil
	}
	return kaitenerrors.UnprocessableEntityWithErrors("UpdateLicenseEntitlementNotes.NulCharacterInNote",
		"a note holds a NUL character (U+0000): remove it", details...)
}

func entryLocation(index int, field string) string {
	return fmt.Sprintf("body.entries[%d].%s", index, field)
}
