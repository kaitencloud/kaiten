package server_test

import (
	"context"
	"fmt"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/config"
	"github.com/kaitencloud/kaiten/api/internal/admin"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/database"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/database/migrate"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/http/server"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/usageledger"
)

func TestExternalUsageLedgerPartitionAuthority(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 90*time.Second)
	defer cancel()
	dsn := newPostgres(t, ctx)
	bootstrap, err := database.ConnectDB(dsn)
	require.NoError(t, err)
	t.Cleanup(bootstrap.Close)
	_, err = bootstrap.Exec(ctx, `
		CREATE ROLE ledger_migrator LOGIN PASSWORD 'ledger_migrator';
		CREATE ROLE ledger_runtime LOGIN PASSWORD 'ledger_runtime';
		ALTER DATABASE kaiten OWNER TO ledger_migrator;
		REVOKE CREATE, TEMPORARY ON DATABASE kaiten FROM PUBLIC;
		REVOKE CREATE ON SCHEMA public FROM PUBLIC;
	`)
	require.NoError(t, err)
	roleDSN := func(role string) string {
		u, err := url.Parse(dsn)
		require.NoError(t, err)
		u.User = url.UserPassword(role, role)
		return u.String()
	}
	migratorDSN := roleDSN("ledger_migrator")
	repair := func(dsn string) error {
		t.Setenv("KAITEN_DATABASE_CONNECTION_STRING", dsn)
		cmd := admin.NewCommand()
		cmd.SetArgs([]string{"usage-ledger", "ensure-partitions"})
		return cmd.ExecuteContext(ctx)
	}

	require.ErrorContains(t, repair(migratorDSN), "database schema is behind")
	require.NoError(t, migrate.Up(migratorDSN))
	owner, err := database.ConnectDB(migratorDSN)
	require.NoError(t, err)
	t.Cleanup(owner.Close)
	ownerExec := func(sql string) {
		_, err := owner.Exec(ctx, sql)
		require.NoError(t, err)
	}
	ownerExec(`
		GRANT USAGE ON SCHEMA public TO ledger_runtime;
		GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ledger_runtime;
		REVOKE INSERT, UPDATE, DELETE ON public.goose_db_version FROM ledger_runtime;
		GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ledger_runtime;
		ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ledger_runtime;
	`)
	var current time.Time
	require.NoError(t, owner.QueryRow(ctx, `SELECT date_trunc('month', clock_timestamp() AT TIME ZONE 'UTC')`).Scan(&current))
	partition := func(offset int) string {
		return "usage_ledger_p" + current.AddDate(0, offset, 0).Format("2006_01")
	}
	for _, offset := range []int{-1, 0, 12} {
		ownerExec(`DROP TABLE IF EXISTS ` + pgx.Identifier{partition(offset)}.Sanitize())
	}

	runtimeDSN := roleDSN("ledger_runtime")
	runtime, err := database.ConnectDB(runtimeDSN)
	require.NoError(t, err)
	t.Cleanup(runtime.Close)
	var canCreate bool
	require.NoError(t, runtime.QueryRow(ctx, `SELECT has_schema_privilege(current_user, 'public', 'CREATE')`).Scan(&canCreate))
	require.False(t, canCreate)
	cfg := config.Config{}
	cfg.UsageLedger.ExternalPartitions = true
	cfg.UsageLedger.Maintenance.Interval = -1 // drive a sweep explicitly below
	s, err := server.New(ctx, server.Dependencies{DB: runtime}, cfg)
	require.NoError(t, err)
	t.Cleanup(s.Close)
	assertReadyz := func(want int) {
		t.Helper()
		resp, err := s.Router().Test(httptest.NewRequest("GET", "/api/readyz", nil), fiber.TestConfig{})
		require.NoError(t, err)
		defer resp.Body.Close()
		require.Equal(t, want, resp.StatusCode)
	}
	assertReadyz(503)
	require.Error(t, repair(runtimeDSN), "the runtime role cannot provision partitions")
	require.NoError(t, repair(migratorDSN))
	require.NoError(t, repair(migratorDSN), "reruns are safe")
	attached := func(offset int) bool {
		var found bool
		require.NoError(t, owner.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM pg_inherits
			WHERE inhparent = 'usage_ledger'::regclass AND inhrelid = to_regclass($1))`, partition(offset)).Scan(&found))
		return found
	}
	for offset := -1; offset <= 12; offset++ {
		require.True(t, attached(offset), "partition %s", partition(offset))
	}
	assertReadyz(200)

	ownerExec(`DROP TABLE ` + pgx.Identifier{partition(2)}.Sanitize())
	assertReadyz(200) // a gap beyond next month does not gate traffic
	old := current.AddDate(0, -19, 0)
	ownerExec(fmt.Sprintf(`CREATE TABLE %s PARTITION OF usage_ledger FOR VALUES FROM ('%s') TO ('%s')`,
		pgx.Identifier{partition(-19)}.Sanitize(), old.Format(time.DateOnly), old.AddDate(0, 1, 0).Format(time.DateOnly)))
	_, err = runtime.Exec(ctx, `WITH org AS (
		INSERT INTO organization (id, external_id, name)
		VALUES (gen_random_uuid(), 'usage-ledger-role-test', 'Usage ledger role test') RETURNING id
	) INSERT INTO usage_ledger (organization_id, instance_id, entitlement_id, license_id, report_seq,
		reported_at, behavior, aggregation_method, reported_value, value_before, value_after, event_count_after, overage_percent)
	SELECT id, $2, $3, $4, 1, $1, 'append', 'SUM', 1, 0, 1, 1, -1 FROM org`,
		old, uuid.New(), uuid.New(), uuid.New())
	require.NoError(t, err)
	maintenance := usageledger.New(runtime, nil, usageledger.Config{
		ExternalPartitions: true,
		Settings:           usageledger.Settings{RetentionMonths: 18, MaxRetentionMonths: 18, IdempotencyWindow: 35 * 24 * time.Hour},
	})
	require.NoError(t, maintenance.Sweep(ctx))
	require.False(t, attached(2), "maintenance does not create partitions")
	require.True(t, attached(-19), "maintenance does not drop empty old partitions")
	var remaining int
	require.NoError(t, runtime.QueryRow(ctx, `SELECT count(*) FROM usage_ledger WHERE reported_at = $1`, old).Scan(&remaining))
	require.Zero(t, remaining, "maintenance deletes expired rows with runtime DML privileges")

	ownerExec(`DROP TABLE ` + pgx.Identifier{partition(0)}.Sanitize())
	assertReadyz(503) // a previously Ready process must still check current runway
	require.NoError(t, repair(migratorDSN))
	assertReadyz(200)
	require.True(t, attached(-19), "the repair command never drops old partitions")

	// A detached table is not runway even when CREATE IF NOT EXISTS succeeds.
	collision := pgx.Identifier{partition(12)}.Sanitize()
	ownerExec(`ALTER TABLE usage_ledger DETACH PARTITION ` + collision)
	require.ErrorContains(t, repair(migratorDSN), "is not attached")
	require.False(t, attached(12))
}
