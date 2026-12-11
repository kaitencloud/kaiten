package updatesettings

import (
	"context"
	"maps"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/connectorhooks"
	"github.com/kaitencloud/kaiten/api/internal/modules/connectors/registry"
	"github.com/kaitencloud/kaiten/api/internal/modules/connectors/schema"
	connectorsettings "github.com/kaitencloud/kaiten/api/internal/modules/connectors/settings"
)

const owning = "kaiten.integration.test.owning"

// A connector with a member only the server writes, as the Stripe
// connector's connection kind is.
func owningRegistry() *stubConnectorRegistry {
	return &stubConnectorRegistry{connectors: map[string]*registry.Connector{
		owning: {
			Name: owning, Version: "1.0.0",
			SettingsSchema: map[string]any{
				"$schema": "https://json-schema.org/draft/2020-12/schema",
				"type":    "object",
				"properties": map[string]any{
					"apiKey": map[string]any{"type": "string", "writeOnly": true},
					"kind":   map[string]any{"type": "string", "enum": []any{"KEY", "OAUTH"}, "readOnly": true},
					"note":   map[string]any{"type": "string"},
				},
				"additionalProperties": false,
			},
		},
	}}
}

// preparingHooks sets kind to KEY when the write carries a key, as the
// Stripe connector's Prepare does, and records what it saw.
type preparingHooks struct {
	validatingHooks
	seen []map[string]any
}

func (h *preparingHooks) PrepareSettings(_ context.Context, _ uuid.UUID, merged, _ map[string]any) (map[string]any, error) {
	h.seen = append(h.seen, maps.Clone(merged))
	out := maps.Clone(merged)
	if _, ok := out["apiKey"]; ok {
		out["kind"] = "KEY"
	}
	return out, nil
}

func storedSettings(t *testing.T, name string) map[string]any {
	t.Helper()
	stored, err := connectorsettings.NewStore("kaiten/connectors").Get(context.Background(), defaultUserProvider().user.OrganizationID, name)
	require.NoError(t, err)
	return stored
}

func TestHandler_Handle_ReadOnlyMembersAreTheServers(t *testing.T) {
	h := newTestHandler(t, defaultUserProvider(), owningRegistry())
	connectorHooks := &preparingHooks{}
	h.deps.Hooks = connectorhooks.Registry{owning: connectorHooks}
	ctx := context.Background()

	t.Run("a client cannot set one", func(t *testing.T) {
		_, err := h.Execute(ctx, owning, schema.ConnectorSettings{Settings: map[string]any{"note": "first", "kind": "OAUTH"}})
		require.NoError(t, err)

		require.NotContains(t, connectorHooks.seen[0], "kind", "the body's value is dropped before the hook")
		require.NotContains(t, storedSettings(t, owning), "kind")
	})

	t.Run("the hook derives it, and that is what is stored", func(t *testing.T) {
		_, err := h.Execute(ctx, owning, schema.ConnectorSettings{Settings: map[string]any{"apiKey": "secret", "note": "keyed"}})
		require.NoError(t, err)

		require.Equal(t, "KEY", storedSettings(t, owning)["kind"])
		require.Equal(t, "KEY", connectorHooks.merged[len(connectorHooks.merged)-1]["kind"], "validation sees the prepared settings")
	})

	t.Run("a write that omits it keeps it, and one that sends another is ignored", func(t *testing.T) {
		before := len(connectorHooks.seen)
		_, err := h.Execute(ctx, owning, schema.ConnectorSettings{Settings: map[string]any{"note": "options only", "kind": "OAUTH"}})
		require.NoError(t, err)

		require.Equal(t, "KEY", connectorHooks.seen[before]["kind"], "the stored value reaches the hook")
		stored := storedSettings(t, owning)
		require.Equal(t, "KEY", stored["kind"])
		require.Equal(t, "options only", stored["note"])
	})
}
