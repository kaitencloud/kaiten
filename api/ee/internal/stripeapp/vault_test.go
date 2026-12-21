package stripeapp

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	connectorsettings "github.com/kaitencloud/kaiten/api/internal/modules/connectors/settings"
)

// The token set lives beside the connector's settings, at …/oauth, and a
// write replaces it whole.
func TestVaultTokensRoundTrip(t *testing.T) {
	file := filepath.Join(t.TempDir(), "vault.json")
	t.Setenv("VAULT_ADDR", "")
	t.Setenv("VAULT_FAKE_FILE_PATH", file)
	v := &vaultTokens{basePath: "kaiten/connectors/", connector: "kaiten.integration.billing.stripe"}
	org := uuid.New()

	_, found, err := v.Read(t.Context(), org)
	require.NoError(t, err)
	require.False(t, found)

	expires := time.Date(2027, 1, 4, 11, 0, 0, 0, time.UTC)
	require.NoError(t, v.Write(t.Context(), org, tokenSet{AccessToken: "ek_1", RefreshToken: "rt_1", AccessTokenExpiresAt: expires}))
	require.NoError(t, v.Write(t.Context(), org, tokenSet{RefreshToken: "rt_2", AccessTokenExpiresAt: expires}))

	set, found, err := v.Read(t.Context(), org)
	require.NoError(t, err)
	require.True(t, found)
	require.Equal(t, tokenSet{RefreshToken: "rt_2", AccessTokenExpiresAt: expires}, set, "the second write replaced the first whole")

	raw, err := os.ReadFile(file)
	require.NoError(t, err)
	var store map[string]map[string]any
	require.NoError(t, json.Unmarshal(raw, &store))
	require.Contains(t, store, "kaiten/connectors/"+org.String()+"/kaiten.integration.billing.stripe/oauth")
}

// Deleting the set leaves the connector's settings where they are, and
// deleting it again is no error.
func TestVaultTokensDelete(t *testing.T) {
	t.Setenv("VAULT_ADDR", "")
	t.Setenv("VAULT_FAKE_FILE_PATH", filepath.Join(t.TempDir(), "vault.json"))
	const connector = "kaiten.integration.billing.stripe"
	v := &vaultTokens{basePath: "kaiten/connectors", connector: connector}
	settings := connectorsettings.NewStore("kaiten/connectors")
	org := uuid.New()
	require.NoError(t, settings.Replace(t.Context(), org, connector, map[string]any{"connectionKind": "KEY"}))
	require.NoError(t, v.Write(t.Context(), org, tokenSet{AccessToken: "ek_1", RefreshToken: "rt_1"}))

	require.NoError(t, v.Delete(t.Context(), org))
	require.NoError(t, v.Delete(t.Context(), org))

	_, found, err := v.Read(t.Context(), org)
	require.NoError(t, err)
	require.False(t, found)
	stored, err := settings.Get(t.Context(), org, connector)
	require.NoError(t, err)
	require.Equal(t, "KEY", stored["connectionKind"])
}
