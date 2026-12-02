package admin

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestUsageLedgerCommandIsLazyAndRequiresExplicitDSN(t *testing.T) {
	// No usable database even if a regression starts consulting libpq defaults.
	t.Setenv("PGHOST", t.TempDir())
	for _, args := range [][]string{
		{"--help"},
		{"migrate", "up", "--help"},
		{"usage-ledger", "--help"},
		{"usage-ledger", "ensure-partitions", "--help"},
	} {
		result := runAdminTools(t, "", args...)
		require.NoError(t, result.Err, "%v", args)
	}

	result := runAdminTools(t, "", "usage-ledger", "ensure-partitions", "extra")
	require.ErrorContains(t, result.Err, "unknown command")
	result = runAdminTools(t, "", "usage-ledger", "ensure-partitions")
	require.ErrorContains(t, result.Err, "KAITEN_DATABASE_CONNECTION_STRING is required")
}
