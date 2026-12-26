package migrations

import (
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/database/history"
	"github.com/kaitencloud/kaiten/api/ee/internal/database/target"
)

func TestManagedCoreVersions(t *testing.T) {
	const baseline = 2
	versions := []int64{0, 1, baseline, 3}
	for _, applied := range [][]int64{nil, {0}, {0, 1}, {0, 1, 2}, {0, 1, 2, 3}} {
		require.NoError(t, checkManagedCoreVersions(versions, applied, baseline, []int64{3}))
	}
	require.ErrorContains(t, checkManagedCoreVersions(versions, nil, baseline, nil), "unapproved pending Core migration 3")
	require.ErrorContains(t, checkManagedCoreVersions(versions, []int64{0, 2}, baseline, []int64{3}), "not a recognized applied prefix")
	require.Error(t, checkManagedCoreVersions(versions, []int64{0, 1, 2, 3, 4}, baseline, nil))
}

func TestManagedCloudUp(t *testing.T) {
	coreDSN, saasDSN := cloudFixtureAt(t, 0)
	core, saas := fixtureConn(t, coreDSN), fixtureConn(t, saasDSN)
	pending := pendingCoreVersions(t, viewerCoreVersion)
	binding := cloudBinding{
		corePin: managedFixturePin(t, core), saasPin: managedFixturePin(t, saas),
		baseline: viewerCoreVersion, allowed: pending,
		publication: "fixture_outbox", cdcRole: "fixture_cdc",
	}
	wrong := binding
	wrong.saasPin = strings.Repeat("0", 64)
	require.ErrorContains(t, managedCloudUp(t.Context(), coreDSN, saasDSN, wrong), "SaaS migration preflight: migration target fingerprint")
	var ledger bool
	require.NoError(t, core.QueryRow(t.Context(), "SELECT to_regclass('goose_db_version') IS NOT NULL").Scan(&ledger))
	require.False(t, ledger, "wrong SaaS target must be caught before the first Core write")

	_, err := core.Exec(t.Context(), "GRANT CREATE ON SCHEMA public TO fixture_saas_migrator")
	require.NoError(t, err)
	sameDatabase := strings.Replace(saasDSN, "/saas?", "/core?", 1)
	sameBinding := binding
	sameBinding.saasPin = managedFixturePin(t, fixtureConn(t, sameDatabase))
	require.ErrorContains(t, managedCloudUp(t.Context(), coreDSN, sameDatabase, sameBinding), "must be different databases")
	require.NoError(t, core.QueryRow(t.Context(), "SELECT to_regclass('goose_db_version') IS NOT NULL").Scan(&ledger))
	require.False(t, ledger)

	require.NoError(t, managedCloudUp(t.Context(), coreDSN, saasDSN, binding))
	require.Equal(t, pending[len(pending)-1], fixtureVersion(t, core))
	saasBefore, err := history.Read(t.Context(), saasDSN)
	require.NoError(t, err)
	require.Equal(t, history.ExpectedVersion, saasBefore.Version())
	var publicationOID uint32
	require.NoError(t, core.QueryRow(t.Context(), "SELECT oid FROM pg_publication WHERE pubname = $1", binding.publication).Scan(&publicationOID))
	var granted bool
	require.NoError(t, core.QueryRow(t.Context(), "SELECT has_table_privilege('fixture_cdc', 'public.outbox_events', 'SELECT')").Scan(&granted))
	require.True(t, granted)

	// Same contract on upgrade: no SQL delta, rebinding, or new publication.
	binding.allowed = nil
	require.NoError(t, managedCloudUp(t.Context(), coreDSN, saasDSN, binding))
	saasAfter, err := history.Read(t.Context(), saasDSN)
	require.NoError(t, err)
	require.Equal(t, saasBefore, saasAfter)
	var afterOID uint32
	require.NoError(t, core.QueryRow(t.Context(), "SELECT oid FROM pg_publication WHERE pubname = $1", binding.publication).Scan(&afterOID))
	require.Equal(t, publicationOID, afterOID)
}

func managedFixturePin(t *testing.T, conn *pgx.Conn) string {
	t.Helper()
	var pin string
	require.NoError(t, conn.QueryRow(t.Context(), target.BindingSQL).Scan(&pin))
	return pin
}
