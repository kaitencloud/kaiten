package updatelicenseentitlementnotes

import (
	"reflect"
	"strconv"
	"testing"

	"github.com/stretchr/testify/require"
)

// The contract's maxItems, a literal in a struct tag, and MaxEntries are one
// value.
func TestMaxEntriesIsTheContractsMaxItems(t *testing.T) {
	field, ok := reflect.TypeFor[LicenseEntitlementNoteChanges]().FieldByName("Entries")
	require.True(t, ok)
	require.Equal(t, strconv.Itoa(MaxEntries), field.Tag.Get("maxItems"))
}
