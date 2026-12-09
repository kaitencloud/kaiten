package common

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestReadOnlyFields(t *testing.T) {
	schema := map[string]any{"properties": map[string]any{
		"kind":   map[string]any{"type": "string", "readOnly": true},
		"apiKey": map[string]any{"type": "string", "writeOnly": true},
		"url":    map[string]any{"type": "string"},
		"mode":   map[string]any{"type": "boolean", "readOnly": true},
	}}

	require.Equal(t, []string{"kind", "mode"}, ReadOnlyFields(schema))
	require.Empty(t, ReadOnlyFields(map[string]any{}))
}

func TestKeepServerOwned(t *testing.T) {
	stored := map[string]any{"kind": "OAUTH", "url": "https://old"}

	kept := KeepServerOwned(map[string]any{"kind": "KEY", "mode": true, "url": "https://new"}, stored, []string{"kind", "mode"})

	require.Equal(t, map[string]any{"kind": "OAUTH", "url": "https://new"}, kept,
		"a client's values are dropped, the stored ones kept, and one never stored stays absent")

	first := KeepServerOwned(map[string]any{"kind": "OAUTH", "url": "https://x"}, nil, []string{"kind"})
	require.Equal(t, map[string]any{"url": "https://x"}, first, "a first configuration cannot set one either")

	incoming := map[string]any{"url": "https://x"}
	require.Equal(t, incoming, KeepServerOwned(incoming, stored, nil), "a connector without readOnly members is untouched")
}
