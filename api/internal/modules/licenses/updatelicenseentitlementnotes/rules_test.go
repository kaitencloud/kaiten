package updatelicenseentitlementnotes

import (
	"errors"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

func appError(t *testing.T, err error) *kaitenerrors.Error {
	t.Helper()
	var appErr *kaitenerrors.Error
	require.True(t, errors.As(err, &appErr), "want an *apierrors.Error, got %v", err)
	return appErr
}

func TestRemoves_OnlyAnEntryWithNothingLeft(t *testing.T) {
	require.True(t, removes(schema.LicenseEntitlementNoteEntry{EntitlementSlug: "seats"}))
	require.False(t, removes(schema.LicenseEntitlementNoteEntry{EntitlementSlug: "seats", Note: "ask sales"}))
	require.False(t, removes(schema.LicenseEntitlementNoteEntry{EntitlementSlug: "seats", ToDecide: true}))
}

func TestRefuseDuplicates_ListsEveryRepeatAtItsPlace(t *testing.T) {
	require.NoError(t, refuseDuplicates(nil))
	require.NoError(t, refuseDuplicates([]schema.LicenseEntitlementNoteEntry{
		{EntitlementSlug: "seats"}, {EntitlementSlug: "sso"},
	}))

	err := refuseDuplicates([]schema.LicenseEntitlementNoteEntry{
		{EntitlementSlug: "seats"}, {EntitlementSlug: "sso"}, {EntitlementSlug: "seats", Note: "again"},
	})

	appErr := appError(t, err)
	require.True(t, kaitenerrors.IsUnprocessable(err))
	require.Equal(t, "UpdateLicenseEntitlementNotes.DuplicateEntitlement", appErr.Code)
	require.Len(t, appErr.Errors, 1)
	require.Equal(t, "body.entries[2].entitlementSlug", appErr.Errors[0].Location)
	require.Equal(t, "seats", appErr.Errors[0].Value)
}

func TestRefuseMarks_NoMarkIsAlwaysAllowed(t *testing.T) {
	for _, state := range []schema.LifecycleState{schema.Draft, schema.Published, schema.Archived} {
		require.NoError(t, refuseMarks("pro-v2", state, nil), "a note's text is allowed on a %s version", state)
	}
}

func TestRefuseMarks_ToDecideOnADraftOnly(t *testing.T) {
	marks := []mark{{index: 0, entitlementSlug: "seats"}}
	require.NoError(t, refuseMarks("pro-v2", schema.Draft, marks))

	for _, state := range []schema.LifecycleState{schema.Published, schema.Archived} {
		err := refuseMarks("pro-v2", state, marks)

		require.True(t, kaitenerrors.IsUnprocessable(err), state)
		require.Equal(t, "UpdateLicenseEntitlementNotes.ToDecideOnDraftOnly", kaitenerrors.GetCode(err))
	}
}

// The state refuses the whole write before a cell is looked at: on a published
// version a granted cell is refused for the state, not for its grant.
func TestRefuseMarks_TheStateComesFirst(t *testing.T) {
	err := refuseMarks("pro-v2", schema.Published, []mark{{index: 0, entitlementSlug: "seats", granted: true}})

	require.Equal(t, "UpdateLicenseEntitlementNotes.ToDecideOnDraftOnly", kaitenerrors.GetCode(err))
}

func TestRefuseMarks_ListsTheGrantedCells(t *testing.T) {
	err := refuseMarks("pro-v2", schema.Draft, []mark{
		{index: 0, entitlementSlug: "seats", granted: true},
		{index: 1, entitlementSlug: "sso"},
		{index: 3, entitlementSlug: "storage", granted: true},
	})

	appErr := appError(t, err)
	require.True(t, kaitenerrors.IsConflict(err))
	require.Equal(t, "UpdateLicenseEntitlementNotes.EntitlementGranted", appErr.Code)
	require.Len(t, appErr.Errors, 2)
	require.Equal(t, "seats", appErr.Errors[0].Value)
	require.Equal(t, "body.entries[0].toDecide", appErr.Errors[0].Location)
	require.Equal(t, "storage", appErr.Errors[1].Value)
	require.Equal(t, "body.entries[3].toDecide", appErr.Errors[1].Location)
}

func TestRefuseMarks_ACombinedEntitlementHasNothingToDecide(t *testing.T) {
	err := refuseMarks("pro-v2", schema.Draft, []mark{
		{index: 0, entitlementSlug: "seats", granted: true},
		{index: 1, entitlementSlug: "total-calls", combined: true},
	})

	appErr := appError(t, err)
	require.True(t, kaitenerrors.IsUnprocessable(err))
	require.Equal(t, "UpdateLicenseEntitlementNotes.EntitlementIsCombined", appErr.Code)
	require.Len(t, appErr.Errors, 1)
	require.Equal(t, "total-calls", appErr.Errors[0].Value)
}
