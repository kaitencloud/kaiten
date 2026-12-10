package entitlementnotes

import (
	"errors"
	"testing"

	"github.com/stretchr/testify/require"

	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// TestCellsToDecide_ListsEachEntitlementInErrors pins the refusal the console
// reads: a 409 under PublishLicense.CellsToDecide, one entry of errors[] per
// entitlement, its slug as the value.
func TestCellsToDecide_ListsEachEntitlementInErrors(t *testing.T) {
	err := CellsToDecide("pro-v2", []string{"seats", "sso"})

	var appErr *kaitenerrors.Error
	require.True(t, errors.As(err, &appErr))
	require.True(t, kaitenerrors.IsConflict(err))
	require.Equal(t, "PublishLicense.CellsToDecide", appErr.Code)
	require.Contains(t, appErr.Message, `"pro-v2"`)
	require.Len(t, appErr.Errors, 2)
	for i, slug := range []string{"seats", "sso"} {
		require.Equal(t, "entitlement", appErr.Errors[i].Location)
		require.Equal(t, slug, appErr.Errors[i].Value)
	}

	problem := kaitenerrors.ProblemFrom(err, "/api/licenses/pro-v2/publish")
	require.Equal(t, 409, problem.Status)
	require.Equal(t, CellsToDecideCode, problem.Code)
	require.Len(t, problem.Errors, 2)
}
