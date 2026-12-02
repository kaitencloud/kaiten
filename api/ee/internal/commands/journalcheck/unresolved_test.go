package journalcheck

import (
	"bytes"
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/database/history"
)

func TestUnresolvedCommandScopedAndBounded(t *testing.T) {
	store, attempt := uuid.New(), uuid.New()
	args := []string{"--database", "fixture_saas", "--store-id", store.String()}
	for _, tc := range []struct{ limit, dsn, wantsError string }{
		{"2", "synthetic scoped driver", ""},
		{"0", "synthetic scoped driver", "--limit"},
		{"101", "synthetic scoped driver", "--limit"},
		{"2", "", unresolvedDSNEnv + " is required"},
	} {
		calls := 0
		var out bytes.Buffer
		cmd := newUnresolvedCommand(func(env string) string {
			require.Equal(t, unresolvedDSNEnv, env)
			return tc.dsn
		}, func(_ context.Context, dsn, db string, pin uuid.UUID, limit int) ([]history.UnresolvedJournalItem, error) {
			calls++
			require.Equal(t, tc.dsn, dsn)
			require.Equal(t, "fixture_saas", db)
			require.Equal(t, store, pin)
			require.Equal(t, 2, limit)
			return []history.UnresolvedJournalItem{{Kind: "resend", AttemptID: attempt, Phase: "held", ClaimedAt: time.Unix(1, 0).UTC()}}, nil
		})
		cmd.SetOut(&out)
		cmd.SilenceUsage, cmd.SilenceErrors = true, true
		cmd.SetArgs(append(append([]string{}, args...), "--limit", tc.limit))
		err := cmd.ExecuteContext(t.Context())
		if tc.wantsError != "" {
			require.ErrorContains(t, err, tc.wantsError)
			require.Empty(t, out.String())
			require.Zero(t, calls)
			continue
		}
		require.NoError(t, err)
		require.Equal(t, 1, calls)
		require.JSONEq(t, `[{"kind":"resend","attemptId":"`+attempt.String()+`","phase":"held","claimedAt":"1970-01-01T00:00:01Z"}]`, out.String())
	}
}
