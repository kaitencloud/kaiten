package migrations

import (
	"context"
	"database/sql"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/pressly/goose/v3"
	"github.com/pressly/goose/v3/lock"
	"github.com/stretchr/testify/require"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/modules/postgres"

	"github.com/kaitencloud/kaiten/api/ee/internal/database/history"
	"github.com/kaitencloud/kaiten/api/ee/internal/database/target"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/database"
)

const (
	previousCoreVersion int64 = 20261126120000
	viewerCoreVersion   int64 = 20261201094500
)

// pendingCoreVersions lists the embedded Core migrations newer than baseline,
// so that a new Core migration does not make these fixtures refuse it.
func pendingCoreVersions(t *testing.T, baseline int64) []int64 {
	t.Helper()
	versions, err := coreMigrationVersions()
	require.NoError(t, err)
	at := slices.Index(versions, baseline)
	require.GreaterOrEqual(t, at, 0, "baseline is not an embedded Core migration")
	pending := versions[at+1:]
	require.NotEmpty(t, pending)
	return pending
}

func TestCloudUpRequiresDistinctTargetPins(t *testing.T) {
	t.Setenv(coreDSNEnv, "fixture-core-not-a-dsn")
	t.Setenv(dsnEnv, "fixture-saas-not-a-dsn")
	core, saas := strings.Repeat("a", 64), strings.Repeat("b", 64)
	for _, tc := range []struct{ name, core, saas string }{
		{"missing Core pin", "", saas},
		{"missing SaaS pin", core, ""},
		{"malformed Core pin", "invalid", saas},
		{"malformed SaaS pin", core, "invalid"},
		{"shared pin", core, core},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cmd := cloudUpCommand()
			cmd.SilenceErrors, cmd.SilenceUsage = true, true
			cmd.SetArgs([]string{"--core-target-fingerprint=" + tc.core, "--saas-target-fingerprint=" + tc.saas})
			require.ErrorContains(t, cmd.ExecuteContext(t.Context()), "must be distinct 64-character lowercase SHA-256 hex strings")
		})
	}
}

func TestCloudUpExistingDatabases(t *testing.T) {
	coreDSN, saasDSN := cloudFixture(t)
	ctx := t.Context()
	core := fixtureConn(t, coreDSN)
	saas := fixtureConn(t, saasDSN)
	corePin := fixturePin(t, core)
	// Synthetic migration fixture only; this does not authorize a release.
	allowed := pendingCoreVersions(t, previousCoreVersion)

	// An uninitialized SaaS target must not get a ledger, nor may Core apply.
	require.ErrorContains(t, cloudUp(ctx, coreDSN, saasDSN, corePin, strings.Repeat("a", 64), allowed), "no SaaS delta is approved")
	var hasLedger bool
	require.NoError(t, saas.QueryRow(ctx, "SELECT to_regclass('goose_db_version') IS NOT NULL").Scan(&hasLedger))
	require.False(t, hasLedger)
	require.Equal(t, previousCoreVersion, fixtureVersion(t, core))

	require.NoError(t, history.Up(ctx, saasDSN))
	saasPin := fixturePin(t, saas)
	before, err := history.Read(ctx, saasDSN)
	require.NoError(t, err)
	require.ErrorContains(t, cloudUp(ctx, saasDSN, coreDSN, corePin, saasPin, allowed), "expected an existing Core schema")
	require.ErrorContains(t, cloudUp(ctx, coreDSN, saasDSN, corePin, saasPin, nil), "unapproved pending Core migration")

	t.Run("same name and role on wrong server", func(t *testing.T) {
		wrongCoreDSN, wrongSaaSDSN := cloudFixture(t)
		require.NoError(t, history.Up(t.Context(), wrongSaaSDSN))
		wrongCore := fixtureConn(t, wrongCoreDSN)
		require.ErrorContains(t, cloudUp(t.Context(), wrongCoreDSN, saasDSN, corePin, saasPin, allowed),
			"preflight Core migrations: migration target fingerprint does not match")
		require.ErrorContains(t, cloudUp(t.Context(), coreDSN, wrongSaaSDSN, corePin, saasPin, allowed),
			"SaaS migration preflight: migration target fingerprint does not match")
		require.Equal(t, previousCoreVersion, fixtureVersion(t, wrongCore))
		require.Equal(t, previousCoreVersion, fixtureVersion(t, core))
	})

	t.Run("Core pending drift during lock wait", func(t *testing.T) {
		blocker := fixtureConn(t, coreDSN)
		result := waitForCloudLock(t, blocker, func(ctx context.Context) error {
			return cloudUp(ctx, coreDSN, saasDSN, corePin, saasPin, allowed)
		})
		// Simulate concurrent ledger change, without running Down or touching
		// the schema. Seed its original row back after checking refusal.
		var id int
		var ts time.Time
		err := blocker.QueryRow(t.Context(), "DELETE FROM goose_db_version WHERE version_id = $1 RETURNING id, tstamp", previousCoreVersion).Scan(&id, &ts)
		require.NoError(t, err)
		unlockCloud(t, blocker)
		err = <-result
		require.ErrorContains(t, err, "apply Core migrations:")
		require.ErrorContains(t, err, "unapproved pending Core migration")
		require.Less(t, fixtureVersion(t, core), previousCoreVersion, "neither the missing version nor the approved one may be applied")
		_, err = core.Exec(t.Context(), "INSERT INTO goose_db_version (id, version_id, is_applied, tstamp) VALUES ($1, $2, TRUE, $3)", id, previousCoreVersion, ts)
		require.NoError(t, err)
	})

	t.Run("SaaS identity drift after Core and safe retry", func(t *testing.T) {
		blocker := fixtureConn(t, saasDSN)
		result := waitForCloudLock(t, blocker, func(ctx context.Context) error {
			return cloudUp(ctx, coreDSN, saasDSN, corePin, saasPin, allowed)
		})
		require.Equal(t, allowed[len(allowed)-1], fixtureVersion(t, core), "Core must commit before waiting for the SaaS lock")
		_, err := blocker.Exec(t.Context(), "UPDATE goose_db_version SET tstamp = tstamp + interval '1 second' WHERE version_id = 0")
		require.NoError(t, err)
		unlockCloud(t, blocker)
		require.ErrorContains(t, <-result, "verify SaaS after Core: migration target fingerprint does not match")
		_, err = saas.Exec(t.Context(), "UPDATE goose_db_version SET tstamp = $1 WHERE version_id = 0", before.AppliedAt(0))
		require.NoError(t, err)
		require.NoError(t, cloudUp(t.Context(), coreDSN, saasDSN, corePin, saasPin, allowed))
		after, err := history.Read(t.Context(), saasDSN)
		require.NoError(t, err)
		require.Equal(t, before, after)
	})
}

func cloudFixture(t *testing.T) (string, string) {
	t.Helper()
	return cloudFixtureAt(t, previousCoreVersion)
}

func cloudFixtureAt(t *testing.T, coreThrough int64) (string, string) {
	t.Helper()
	if testing.Short() {
		t.Skip("requires disposable PostgreSQL")
	}
	ctx := t.Context()
	pg, err := postgres.Run(ctx, "postgres:17.4", postgres.WithDatabase("core"), postgres.BasicWaitStrategies(),
		testcontainers.WithCmd("postgres", "-c", "wal_level=logical"))
	testcontainers.CleanupContainer(t, pg)
	require.NoError(t, err)
	adminDSN, err := pg.ConnectionString(ctx, "sslmode=disable")
	require.NoError(t, err)
	admin := fixtureConn(t, adminDSN)
	// Migration roles own only their own fixture database. In particular the
	// fingerprint must be readable without access to pg_control_system().
	_, err = admin.Exec(ctx, `CREATE ROLE fixture_core_migrator LOGIN PASSWORD 'fixture-core-only';
		CREATE ROLE fixture_saas_migrator LOGIN PASSWORD 'fixture-saas-only';
		ALTER DATABASE core OWNER TO fixture_core_migrator`)
	require.NoError(t, err)
	_, err = admin.Exec(ctx, "CREATE DATABASE saas OWNER fixture_saas_migrator")
	require.NoError(t, err)
	_, err = admin.Exec(ctx, `COMMENT ON DATABASE core IS 'kaiten-cloud:0c0c0000-0000-4000-8000-000000000001';
		COMMENT ON DATABASE saas IS 'kaiten-cloud:0c0c0000-0000-4000-8000-000000000002';
		CREATE ROLE fixture_cdc LOGIN REPLICATION;
		GRANT USAGE ON SCHEMA public TO fixture_cdc;
		GRANT EXECUTE ON FUNCTION pg_catalog.pg_logical_emit_message(boolean, text, text, boolean) TO fixture_cdc`)
	require.NoError(t, err)
	fixtureURL, err := url.Parse(adminDSN)
	require.NoError(t, err)
	fixtureURL.User = url.UserPassword("fixture_core_migrator", "fixture-core-only")
	coreDSN := fixtureURL.String()
	fixtureURL.Path = "/saas"
	fixtureURL.User = url.UserPassword("fixture_saas_migrator", "fixture-saas-only")
	saasDSN := fixtureURL.String()
	if coreThrough == 0 {
		return coreDSN, saasDSN
	}

	db, err := sql.Open("pgx", coreDSN)
	require.NoError(t, err)
	t.Cleanup(func() { _ = db.Close() })
	files, err := database.MigrationFiles()
	require.NoError(t, err)
	provider, err := goose.NewProvider(goose.DialectPostgres, db, files)
	require.NoError(t, err)
	_, err = provider.UpTo(ctx, coreThrough)
	require.NoError(t, err)
	return coreDSN, saasDSN
}

func fixtureConn(t *testing.T, dsn string) *pgx.Conn {
	t.Helper()
	conn, err := pgx.Connect(t.Context(), dsn)
	require.NoError(t, err)
	t.Cleanup(func() { _ = conn.Close(context.Background()) })
	return conn
}

func fixturePin(t *testing.T, conn *pgx.Conn) string {
	t.Helper()
	pin, err := target.Fingerprint(t.Context(), conn)
	require.NoError(t, err)
	require.True(t, target.ValidFingerprint(pin))
	return pin
}

func fixtureVersion(t *testing.T, conn *pgx.Conn) int64 {
	t.Helper()
	var got int64
	require.NoError(t, conn.QueryRow(t.Context(), "SELECT max(version_id) FROM goose_db_version").Scan(&got))
	return got
}

func waitForCloudLock(t *testing.T, blocker *pgx.Conn, run func(context.Context) error) <-chan error {
	t.Helper()
	_, err := blocker.Exec(t.Context(), "SELECT pg_advisory_lock($1)", lock.DefaultLockID)
	require.NoError(t, err)
	ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
	t.Cleanup(cancel)
	result := make(chan error, 1)
	go func() { result <- run(ctx) }()
	// Observe a waiter actually blocked on this session, after both unlocked
	// preflights, rather than relying on sleeps or connection counts.
	require.Eventually(t, func() bool {
		var waiting bool
		err := blocker.QueryRow(ctx, `SELECT EXISTS (
			SELECT FROM pg_catalog.pg_locks WHERE locktype = 'advisory' AND NOT granted
			AND pg_catalog.pg_backend_pid() = ANY(pg_catalog.pg_blocking_pids(pid))
		)`).Scan(&waiting)
		return err == nil && waiting
	}, 10*time.Second, 20*time.Millisecond)
	return result
}

func unlockCloud(t *testing.T, blocker *pgx.Conn) {
	t.Helper()
	var unlocked bool
	require.NoError(t, blocker.QueryRow(t.Context(), "SELECT pg_advisory_unlock($1)", lock.DefaultLockID).Scan(&unlocked))
	require.True(t, unlocked)
}
