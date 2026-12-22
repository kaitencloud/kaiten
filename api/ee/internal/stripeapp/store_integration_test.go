package stripeapp

import (
	"context"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/require"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/modules/postgres"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/provider"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/database/migrate"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/outbox"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/uow"
	connectorstripe "github.com/kaitencloud/kaiten/api/internal/modules/connectors/stripe"
)

// coreSchema is Core's schema, migrated, on a disposable PostgreSQL.
func coreSchema(t *testing.T) *pgxpool.Pool {
	t.Helper()
	image := os.Getenv("KAITEN_TEST_LOCAL_CORE_POSTGRES_IMAGE")
	if image == "" {
		t.Skip("set KAITEN_TEST_LOCAL_CORE_POSTGRES_IMAGE to run the disposable PostgreSQL test")
	}
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	defer cancel()
	container, err := postgres.Run(ctx, image, postgres.BasicWaitStrategies())
	testcontainers.CleanupContainer(t, container)
	require.NoError(t, err)
	dsn, err := container.ConnectionString(ctx, "sslmode=disable")
	require.NoError(t, err)
	require.NoError(t, migrate.Up(dsn))
	pool, err := pgxpool.New(t.Context(), dsn)
	require.NoError(t, err)
	t.Cleanup(pool.Close)
	return pool
}

// coreDatabase is Core's schema with one organization whose Stripe
// connection is OAUTH and ACTIVE.
func coreDatabase(t *testing.T) (*pgxpool.Pool, uuid.UUID) {
	t.Helper()
	pool := coreSchema(t)
	org := uuid.New()
	for _, statement := range []struct {
		sql  string
		args []any
	}{
		{`INSERT INTO organization (id, external_id, name) VALUES ($1, 'org_oauth', 'OAuth')`, []any{org}},
		{`INSERT INTO connector (name, version, settings_schema) VALUES ($1, '1.0.0', '{}'::jsonb)`, []any{connectorstripe.Name}},
		{`INSERT INTO organization_connector_oauth (organization_id, connector_name, external_account_id, livemode)
		  VALUES ($1, $2, 'acct_1', true)`, []any{org, connectorstripe.Name}},
	} {
		_, err := pool.Exec(t.Context(), statement.sql, statement.args...)
		require.NoError(t, err)
	}
	return pool, org
}

func ledgerOn(pool *pgxpool.Pool, lockTimeout time.Duration) *pgLedger {
	uof := uow.NewUnitOfWork(pool)
	return &pgLedger{uof: uof, outbox: outbox.NewScopedRepository(uof), connector: connectorstripe.Name, lockTimeout: lockTimeout}
}

func lossEvents(t *testing.T, pool *pgxpool.Pool, org uuid.UUID) []map[string]any {
	t.Helper()
	rows, err := pool.Query(t.Context(),
		`SELECT data FROM outbox_events WHERE organization_id = $1 AND event_name = 'BILLING_PROVIDER_CONNECTION_LOST'`, org)
	require.NoError(t, err)
	defer rows.Close()
	var out []map[string]any
	for rows.Next() {
		var raw []byte
		require.NoError(t, rows.Scan(&raw))
		var payload map[string]any
		require.NoError(t, json.Unmarshal(raw, &payload))
		out = append(out, payload)
	}
	require.NoError(t, rows.Err())
	return out
}

func TestLedgerOnCoreDatabase(t *testing.T) {
	pool, org := coreDatabase(t)
	l := ledgerOn(pool, 2*time.Second)
	ctx := t.Context()

	rec, found, err := l.Record(ctx, org)
	require.NoError(t, err)
	require.True(t, found)
	require.Equal(t, record{Livemode: true, Lost: false}, rec)

	t.Run("the lock serializes, and a waiter gives up at its timeout", func(t *testing.T) {
		held := make(chan struct{})
		release := make(chan struct{})
		var wg sync.WaitGroup
		wg.Go(func() {
			require.NoError(t, l.Locked(ctx, org, func(context.Context) error {
				close(held)
				<-release
				return nil
			}))
		})
		<-held
		impatient := ledgerOn(pool, 200*time.Millisecond)
		err := impatient.Locked(ctx, org, func(context.Context) error { return nil })
		require.ErrorIs(t, err, errLockTimeout)
		require.NoError(t, impatient.Locked(ctx, uuid.New(), func(context.Context) error { return nil }), "another organization is not held")
		close(release)
		wg.Wait()
		require.NoError(t, impatient.Locked(ctx, org, func(context.Context) error { return nil }), "free again")
	})

	t.Run("a loss rolled back with its transaction is not one", func(t *testing.T) {
		failure := errors.New("vault and database both down")
		err := l.Locked(ctx, org, func(ctx context.Context) error {
			require.NoError(t, l.MarkLost(ctx, org, reasonTokenNotSaved))
			return failure
		})
		require.ErrorIs(t, err, failure)
		rec, _, err := l.Record(ctx, org)
		require.NoError(t, err)
		require.False(t, rec.Lost)
		require.Empty(t, lossEvents(t, pool, org))
	})

	t.Run("a loss is written and announced once", func(t *testing.T) {
		for range 2 {
			require.NoError(t, l.Locked(ctx, org, func(ctx context.Context) error {
				return l.MarkLost(ctx, org, reasonRefreshRefused)
			}))
		}
		rec, _, err := l.Record(ctx, org)
		require.NoError(t, err)
		require.True(t, rec.Lost)
		var reason string
		require.NoError(t, pool.QueryRow(ctx, `SELECT lost_reason FROM organization_connector_oauth WHERE organization_id = $1`, org).Scan(&reason))
		require.Equal(t, reasonRefreshRefused, reason)
		require.Equal(t, []map[string]any{{
			"providerKind": "STRIPE", "connectorName": connectorstripe.Name, "livemode": true,
			"connectionKind": "OAUTH", "reason": reasonRefreshRefused,
		}}, lossEvents(t, pool, org))
	})

	t.Run("a deletion rolled back keeps the record, a committed one removes it", func(t *testing.T) {
		failure := errors.New("vault down")
		err := l.Locked(ctx, org, func(ctx context.Context) error {
			require.NoError(t, l.Delete(ctx, org))
			return failure
		})
		require.ErrorIs(t, err, failure)
		_, found, err := l.Record(ctx, org)
		require.NoError(t, err)
		require.True(t, found, "what is still to forget stays marked")

		for range 2 {
			require.NoError(t, l.Locked(ctx, org, func(ctx context.Context) error { return l.Delete(ctx, org) }))
		}
		_, found, err = l.Record(ctx, org)
		require.NoError(t, err)
		require.False(t, found)
	})
}

// A refresh whose caller leaves once Stripe rotated the pair, on Core's
// database: the pair is saved, the record stays ACTIVE, and the lock goes
// with the transaction the caller's context can no longer commit.
func TestARefreshOutlivesItsCallerOnCoreDatabase(t *testing.T) {
	pool, org := coreDatabase(t)
	dir := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(dir, "live"), []byte("rk_live_App"), 0o600))
	stripeServer := &tokenServer{valid: "rt_0"}
	server := httptest.NewServer(stripeServer)
	t.Cleanup(server.Close)
	now := time.Now()
	vault := &memVault{sets: map[uuid.UUID]tokenSet{org: {AccessToken: "ek_live_0", RefreshToken: "rt_0", AccessTokenExpiresAt: now}}}
	ledger := ledgerOn(pool, 2*time.Second)
	tokens := &Tokens{
		cfg:    Config{Live: Mode{InstallURL: "https://marketplace.stripe.com/oauth/v2/authorize?client_id=ca_1", KeyFile: filepath.Join(dir, "live")}},
		ledger: ledger, vault: vault, api: oauthAPI{base: server.URL, client: server.Client()},
		now: func() time.Time { return now }, sleep: func(time.Duration) {}, timeout: 5 * time.Second,
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	stripeServer.onRefresh = cancel

	_, err := tokens.AccessToken(ctx, org)

	class, _ := code(t, err)
	require.Equal(t, provider.ClassUnavailable, class, "the caller is gone: no verdict")
	require.Equal(t, "rt_1", vault.sets[org].RefreshToken, "the pair Stripe issued is saved")
	rec, found, err := ledger.Record(t.Context(), org)
	require.NoError(t, err)
	require.True(t, found)
	require.False(t, rec.Lost)
	require.Empty(t, lossEvents(t, pool, org))
	require.NoError(t, ledgerOn(pool, 2*time.Second).Locked(t.Context(), org, func(context.Context) error { return nil }),
		"the lock went with the transaction")
	require.NoError(t, pool.Ping(t.Context()))
}
