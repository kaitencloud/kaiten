package journalstatus

import (
	"context"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/database/history"
)

func TestCommandRequiresExplicitScopedInspectionInputs(t *testing.T) {
	const store = "0ca85e3e-d834-42ca-9793-97e55a7f67bc"
	for _, tc := range []struct{ pin, credential, err string }{
		{"", "fixture", "--store-id"},
		{strings.ToUpper(store), "fixture", "--store-id"},
		{uuid.Nil.String(), "fixture", "--store-id"},
		{store, " ", dsnEnv + " is required"},
		{store, "fixture", ""},
	} {
		var output strings.Builder
		reads := 0
		cmd := newCommand(func(env string) string {
			require.Equal(t, dsnEnv, env)
			return tc.credential
		}, func(_ context.Context, dsn string, pin uuid.UUID) (history.JournalStatus, error) {
			reads++
			require.Equal(t, "fixture", dsn)
			require.Equal(t, store, pin.String())
			return history.JournalStatus{Held: 7}, nil
		})
		cmd.SilenceUsage, cmd.SilenceErrors = true, true
		cmd.SetOut(&output)
		cmd.SetArgs([]string{"--store-id", tc.pin})
		err := cmd.ExecuteContext(t.Context())
		if tc.err != "" {
			require.ErrorContains(t, err, tc.err)
			require.Zero(t, reads)
			require.Empty(t, output.String())
			continue
		}
		require.NoError(t, err)
		require.Equal(t, 1, reads)
		require.Contains(t, output.String(), "\"held\":7")
		require.NotContains(t, output.String(), store)
		require.NotContains(t, output.String(), "fixture")
	}
}
