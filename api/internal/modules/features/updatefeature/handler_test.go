package updatefeature

import (
	"testing"

	"github.com/stretchr/testify/require"
)

// An absent description and an empty one are two states of a full replace:
// a PUT that turns one into the other changes the Feature.
func TestSameTextComparesOptionalTextsByValue(t *testing.T) {
	empty, text, same := "", "Export lists.", "Export lists."

	require.True(t, sameText(nil, nil))
	require.True(t, sameText(&text, &same), "compared by value, not by pointer")
	require.False(t, sameText(nil, &empty), "absent is not empty")
	require.False(t, sameText(&empty, nil))
	require.False(t, sameText(&text, &empty))
	require.False(t, sameText(nil, &text))
}
