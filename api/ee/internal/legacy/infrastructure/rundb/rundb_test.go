package rundb

import (
	"context"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/testcontainers/testcontainers-go/modules/postgres"

	"github.com/kaitencloud/kaiten/api/ee/internal/database/history"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/sqlc"
)

// TestMain spins up a single real Postgres container for the whole package
// -- there's exactly one table here and no seed data to reset between
// tests (unlike kaiten's tests/testdb.go, which needs a snapshot/restore
// cycle because its schema is seeded and shared across many test packages).
// Each test below uses its own randomly generated external org id instead,
// so tests never collide without needing per-test container resets.
var testQueries *sqlc.Queries

// demoEntities is the slug set a successful seed records. The exact values
// carry no meaning; what matters is that they survive a round trip (as
// jsonb, unlike the three plain columns this used to be).
var demoEntities = Entities{
	EntitlementGroupSlugs: []string{"delivery", "restaurant-operations"},
	EntitlementSlugs:      []string{"menu_items", "monthly_orders"},
	LicenseSlugs:          []string{"starter", "premium"},
	DeploymentZoneSlugs:   []string{"shared-eu"},
	ComponentSlugs:        []string{"api-2026-7-0"},
	ReleaseSlugs:          []string{"r-2026-7-0"},
	MetadataFieldIDs:      []string{"11111111-1111-1111-1111-111111111111"},
	CustomerSlugs:         []string{"acme"},
	InstanceSlugs:         []string{"acme-prod"},
	FeatureFlagSlugs:      []string{"delivery-tracking-enabled"},
	ServiceAccountSlug:    "sdk",
	FallbackFamilySlugs:   []string{"standard"},
	AddonSlugs:            []string{"priority-support"},
	VoucherIDs:            []string{"22222222-2222-2222-2222-222222222222"},
}

func TestMain(m *testing.M) {
	if os.Getenv("KAITEN_TEST_RETAINED_SAAS_POSTGRES_IMAGE") == "" {
		fmt.Fprintln(os.Stderr, "skipping retained SaaS PostgreSQL tests (no fixture image selected)")
		return
	}
	os.Exit(runTests(m))
}

func runTests(m *testing.M) int {
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()

	container, err := postgres.Run(
		ctx,
		os.Getenv("KAITEN_TEST_RETAINED_SAAS_POSTGRES_IMAGE"),
		postgres.WithDatabase("saas_api"),
		postgres.WithUsername("saas_api"),
		postgres.WithPassword("saas_api"),
		postgres.BasicWaitStrategies(),
	)
	if err != nil {
		fmt.Fprintf(os.Stderr, "failed to start postgres container: %v\n", err)
		return 1
	}
	defer func() { _ = container.Terminate(context.Background()) }()

	connString, err := container.ConnectionString(ctx)
	if err != nil {
		fmt.Fprintf(os.Stderr, "failed to get connection string: %v\n", err)
		return 1
	}
	host, err := container.Host(ctx)
	if err != nil {
		fmt.Fprintf(os.Stderr, "failed to get container host: %v\n", err)
		return 1
	}
	if strings.Contains(strings.ToLower(connString), "localhost") {
		connString = strings.Replace(connString, "localhost", host, 1)
	}

	if err := history.Up(ctx, connString); err != nil {
		fmt.Fprintf(os.Stderr, "failed to run migrations: %v\n", err)
		return 1
	}

	pool, err := pgxpool.New(ctx, connString)
	if err != nil {
		fmt.Fprintf(os.Stderr, "failed to connect to database: %v\n", err)
		return 1
	}
	defer pool.Close()

	testQueries = sqlc.New(pool)

	return m.Run()
}

// givenClaimedRun starts a run for a fresh, unshared org id and returns that
// id. Every test works on its own org, which is what lets them share one
// Postgres container without depending on each other or on execution order.
func givenClaimedRun(t *testing.T, store *Store) string {
	t.Helper()

	orgID := uuid.NewString()
	require.NoError(t, store.Claim(t.Context(), orgID), "claim a run for a fresh org")

	return orgID
}

// expectLatestRun reads back the most recent run and fails if none exists --
// the precondition every assertion below shares.
func expectLatestRun(t *testing.T, store *Store, orgID string) Run {
	t.Helper()

	run, found, err := store.Latest(t.Context(), orgID)
	require.NoError(t, err, "read the latest run")
	require.True(t, found, "expected a run to be recorded for %s", orgID)

	return run
}

func newStore(t *testing.T) *Store {
	t.Helper()

	return New(testQueries, DefaultLeaseTTL)
}

func TestLatest_NoRunEverRecorded(t *testing.T) {
	store := newStore(t)

	run, found, err := store.Latest(t.Context(), uuid.NewString())

	require.NoError(t, err)
	assert.False(t, found, "an org that never seeded has no run, got %+v", run)
}

func TestClaim_StartsANewRun(t *testing.T) {
	store := newStore(t)

	orgID := givenClaimedRun(t, store)

	run := expectLatestRun(t, store, orgID)
	assert.Equal(t, StatusRunning, run.Status)
	assert.Nil(t, run.Entities, "a claim records no entities until the run finishes")
}

func TestClaim_RejectsConcurrentRun(t *testing.T) {
	store := newStore(t)
	orgID := givenClaimedRun(t, store)

	err := store.Claim(t.Context(), orgID)

	assert.ErrorIs(t, err, ErrAlreadyRunning, "a second claim must not start while one is in flight")
}

func TestClaim_ReclaimsAnAbandonedRunPastItsLeaseTTL(t *testing.T) {
	// The row's 'running' status is never cleared here -- that is the crash
	// between Claim and Finish* this is about -- so the only thing that can
	// let a second Claim through is the started_at staleness check.
	//
	// Which side of the lease the run falls on is decided by the TTL the
	// reclaiming store was built with, never by how much wall-clock time the
	// test happens to spend. That is the whole fix. The "not yet abandoned"
	// assertion used to be made against a 50ms lease, and 50ms is a budget one
	// database round trip can spend on its own, so whenever the container was
	// cold or something else had just run (-shuffle=on reorders exactly that),
	// the run really was abandoned by the time we asserted it was not, and
	// Claim correctly returned nil.
	//
	// The two clocks are the other half of it: started_at is Postgres' now(),
	// stale_before is this process's, and the predicate compares them
	// directly. Each assertion below leaves far more slack than any plausible
	// skew -- fifteen minutes on one side, a second on the other -- rather
	// than sleeping and hoping.
	orgID := givenClaimedRun(t, newStore(t))

	require.ErrorIs(t, newStore(t).Claim(t.Context(), orgID), ErrAlreadyRunning,
		"inside a 15-minute lease, so the run is not yet abandoned")

	// A negative TTL puts stale_before a second into the future, which reads as
	// "every running row is already abandoned" -- the state a reclaim has to
	// cope with, reached without waiting for it.
	require.NoError(t, New(testQueries, -time.Second).Claim(t.Context(), orgID),
		"a run past its lease TTL must be reclaimable")

	run := expectLatestRun(t, newStore(t), orgID)
	assert.Equal(t, StatusRunning, run.Status)
}

func TestClaim_AllowsANewRunAfterThePreviousOneFinished(t *testing.T) {
	store := newStore(t)
	orgID := givenClaimedRun(t, store)
	require.NoError(t, store.FinishFailed(t.Context(), orgID))

	err := store.Claim(t.Context(), orgID)

	assert.NoError(t, err, "a finished run must not block the next one")
}

func TestFinishSeeded_RecordsEntities(t *testing.T) {
	store := newStore(t)
	orgID := givenClaimedRun(t, store)

	require.NoError(t, store.FinishSeeded(t.Context(), orgID, demoEntities))

	run := expectLatestRun(t, store, orgID)
	assert.Equal(t, StatusSucceeded, run.Status)
	require.NotNil(t, run.Entities, "a successful seed records what it created")
	assert.Equal(t, demoEntities, *run.Entities)
}

func TestFinishReset_ClearsEntities(t *testing.T) {
	store := newStore(t)
	orgID := givenClaimedRun(t, store)
	require.NoError(t, store.FinishSeeded(t.Context(), orgID, demoEntities))

	require.NoError(t, store.Claim(t.Context(), orgID), "claim the reset run")
	require.NoError(t, store.FinishReset(t.Context(), orgID))

	run := expectLatestRun(t, store, orgID)
	assert.Equal(t, StatusSucceeded, run.Status)
	assert.Nil(t, run.Entities, "a completed reset leaves the org with no demo data")
}

func TestFinishFailed_LeavesPreviousEntitiesUntouched(t *testing.T) {
	store := newStore(t)
	orgID := givenClaimedRun(t, store)
	require.NoError(t, store.FinishSeeded(t.Context(), orgID, demoEntities))

	// A failed reset attempt must not make the UI think existing demo data
	// disappeared -- FinishFailed leaves whatever entities were last recorded
	// untouched, per its own doc comment in rundb.go.
	require.NoError(t, store.Claim(t.Context(), orgID), "claim the reset run that will fail")
	require.NoError(t, store.FinishFailed(t.Context(), orgID))

	run := expectLatestRun(t, store, orgID)
	assert.Equal(t, StatusFailed, run.Status)
	require.NotNil(t, run.Entities, "a failed run must not erase what a previous one recorded")
	assert.Equal(t, demoEntities, *run.Entities)
}
