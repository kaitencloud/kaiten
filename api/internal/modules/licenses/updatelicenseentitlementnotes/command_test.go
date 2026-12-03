package updatelicenseentitlementnotes

import (
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// A note is stored trimmed, the way the console trims it: a note of white
// space only is no note, and removes its cell.
func TestTrimNotes_TrimsAsTheConsoleDoes(t *testing.T) {
	entries := trimNotes([]schema.LicenseEntitlementNoteEntry{
		{EntitlementSlug: "seats", Note: "  ask sales \n"},
		{EntitlementSlug: "sso", Note: "\t \u00a0\u3000\ufeff"},
		{EntitlementSlug: "storage", Note: "\u0085kept\u0085"},
		{EntitlementSlug: "exports", Note: " ", ToDecide: true},
	})

	require.Equal(t, "ask sales", entries[0].Note)
	require.Empty(t, entries[1].Note, "white space only, the byte order mark included, is no text")
	require.True(t, removes(entries[1]))
	require.Equal(t, "\u0085kept\u0085", entries[2].Note, "NEXT LINE is not white space to String.prototype.trim")
	require.Empty(t, entries[3].Note)
	require.False(t, removes(entries[3]), "a mark keeps its cell")
}

func TestTrimNotes_LeavesTheCommandAlone(t *testing.T) {
	sent := []schema.LicenseEntitlementNoteEntry{{EntitlementSlug: "seats", Note: " x "}}

	trimNotes(sent)

	require.Equal(t, " x ", sent[0].Note)
}

func TestRefuseNulCharacters_ListsEveryNoteHoldingOne(t *testing.T) {
	require.NoError(t, refuseNulCharacters([]schema.LicenseEntitlementNoteEntry{{EntitlementSlug: "seats", Note: "fine"}}))

	err := refuseNulCharacters([]schema.LicenseEntitlementNoteEntry{
		{EntitlementSlug: "seats", Note: "a\x00b"},
		{EntitlementSlug: "sso", Note: "fine"},
		{EntitlementSlug: "storage", Note: "\x00"},
	})

	appErr := appError(t, err)
	require.True(t, kaitenerrors.IsUnprocessable(err))
	require.Equal(t, "UpdateLicenseEntitlementNotes.NulCharacterInNote", appErr.Code)
	require.Len(t, appErr.Errors, 2)
	require.Equal(t, "body.entries[0].note", appErr.Errors[0].Location)
	require.Equal(t, "seats", appErr.Errors[0].Value)
	require.Equal(t, "body.entries[2].note", appErr.Errors[1].Location)
	require.Equal(t, "storage", appErr.Errors[1].Value)
}
