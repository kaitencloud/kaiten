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
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/rundb/rundbtest"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/sqlc"
)

// TestMain spins up a single real Postgres container for the whole package
// -- there's exactly one table here and no seed data to reset between
// tests (unlike kaiten's tests/testdb.go, which needs a snapshot/restore
// cycle because its schema is seeded and shared across many test packages).
// Each test below uses its own randomly generated external org id instead,
// so tests never collide without needing per-test container resets.
//
// Without the fixture image, the same tests run against rundbtest's stand-in
// for the table: they are what holds it to the queries.
var testQueries Queries

// putRow writes a row as another process, or another version, left it: age is
// how long ago its run last renewed the lease. A nil entities is NULL.
var putRow func(t *testing.T, orgID, status string, age time.Duration, entities []byte)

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
		fmt.Fprintln(os.Stderr, "no retained SaaS PostgreSQL fixture image selected: testing against the in-memory table")
		memory := rundbtest.New()
		testQueries = memory
		putRow = func(_ *testing.T, orgID, status string, age time.Duration, entities []byte) {
			memory.Put(orgID, rundbtest.Row{Status: status, StartedAt: time.Now().Add(-age), Entities: entities})
		}
		os.Exit(m.Run())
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
	putRow = func(t *testing.T, orgID, status string, age time.Duration, entities []byte) {
		t.Helper()
		_, err := pool.Exec(t.Context(), `INSERT INTO demo_seed_run (external_organization_id, status, started_at, entities)
			VALUES ($1, $2, now() - make_interval(secs => $3::double precision), $4::jsonb)`, orgID, status, age.Seconds(), entities)
		require.NoError(t, err, "write a row")
	}

	return m.Run()
}

// givenClaimedRun starts a seed for a fresh, unshared org id and returns that
// id and the lease. Every test works on its own org, which is what lets them
// share one Postgres container without depending on each other or on execution
// order.
func givenClaimedRun(t *testing.T, store *Store) (string, *Lease) {
	t.Helper()

	orgID := uuid.NewString()
	return orgID, mustClaim(t, store, orgID, OperationSeed)
}

func mustClaim(t *testing.T, store *Store, orgID string, operation Operation) *Lease {
	t.Helper()

	lease, err := store.Claim(t.Context(), orgID, operation)
	require.NoErrorf(t, err, "claim a %s run", operation)
	return lease
}

// givenSeededOrg is an org whose last run seeded the whole dataset.
func givenSeededOrg(t *testing.T, store *Store) string {
	t.Helper()

	orgID, lease := givenClaimedRun(t, store)
	require.NoError(t, lease.FinishSeeded(t.Context(), demoEntities))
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

// lateStore reads every running row as one whose lease expired. A negative TTL
// puts the limit a second into the future, so no test waits for a lease or
// depends on how long a round trip takes: which side of the lease a run falls
// on is decided by the store that looks at it.
func lateStore() *Store { return New(testQueries, -time.Second) }

func TestLatest_NoRunEverRecorded(t *testing.T) {
	run, found, err := newStore(t).Latest(t.Context(), uuid.NewString())

	require.NoError(t, err)
	assert.False(t, found, "an org that never seeded has no run, got %+v", run)
}

func TestClaim_StartsANewRun(t *testing.T) {
	store := newStore(t)

	orgID, lease := givenClaimedRun(t, store)

	run := expectLatestRun(t, store, orgID)
	assert.Equal(t, StatusRunning, run.Status)
	assert.Equal(t, OperationSeed, run.Running)
	assert.Nil(t, run.Entities, "nothing is created yet")
	assert.Nil(t, run.Failure)
	assert.True(t, lease.Entities().Empty())
}

func TestClaim_RejectsConcurrentRun(t *testing.T) {
	store := newStore(t)
	orgID, _ := givenClaimedRun(t, store)

	for _, operation := range []Operation{OperationSeed, OperationReset} {
		_, err := store.Claim(t.Context(), orgID, operation)
		assert.ErrorIsf(t, err, ErrAlreadyRunning, "a %s must not start while a run is in flight", operation)
	}
}

func TestClaim_RejectsASeedOverACompleteDataset(t *testing.T) {
	store := newStore(t)
	orgID := givenSeededOrg(t, store)

	_, err := store.Claim(t.Context(), orgID, OperationSeed)
	require.ErrorIs(t, err, ErrAlreadySeeded)

	run := expectLatestRun(t, store, orgID)
	assert.True(t, run.Complete, "a refused claim changes nothing")
	assert.Equal(t, StatusSucceeded, run.Status)
}

func TestClaim_TakesOverARunPastItsLease(t *testing.T) {
	// The row's 'running' status is never cleared here -- that is the crash
	// between Claim and Finish* this is about.
	store := newStore(t)
	orgID, abandoned := givenClaimedRun(t, store)
	require.NoError(t, abandoned.Record(t.Context(), demoEntities))

	run := expectLatestRun(t, lateStore(), orgID)
	assert.Empty(t, run.Running, "a run nobody renews is not in progress")
	assert.Equal(t, &Failure{Operation: OperationSeed, Reason: ReasonInterrupted}, run.Failure)

	lease := mustClaim(t, lateStore(), orgID, OperationReset)
	assert.Equal(t, demoEntities, lease.Entities(), "the new run knows what the abandoned one created")
	assert.Equal(t, OperationReset, expectLatestRun(t, store, orgID).Running)

	// Should the abandoned run still be alive, it can change nothing more.
	require.ErrorIs(t, abandoned.Record(t.Context(), Entities{}), ErrLeaseLost)
	require.ErrorIs(t, abandoned.FinishSeeded(t.Context(), demoEntities), ErrLeaseLost)
	require.ErrorIs(t, abandoned.FinishFailed(t.Context(), ReasonUnknown), ErrLeaseLost)
	rows, err := testQueries.RenewDemoSeedRun(t.Context(), sqlc.RenewDemoSeedRunParams{ExternalOrganizationID: orgID, Owner: abandoned.run.Owner})
	require.NoError(t, err)
	require.Zero(t, rows)
	require.NoError(t, lease.FinishReset(t.Context()))
}

func TestRenew_KeepsALongRunsLease(t *testing.T) {
	store := newStore(t)
	owner := uuid.NewString()
	orgID := uuid.NewString()
	putRow(t, orgID, "running", time.Hour, []byte(`{"Incomplete":true,"Run":{"Owner":"`+owner+`","Operation":"seed"}}`))
	require.NotNil(t, expectLatestRun(t, store, orgID).Failure, "an hour without a renewal")

	rows, err := testQueries.RenewDemoSeedRun(t.Context(), sqlc.RenewDemoSeedRunParams{ExternalOrganizationID: orgID, Owner: owner})
	require.NoError(t, err)
	require.EqualValues(t, 1, rows)

	assert.Equal(t, OperationSeed, expectLatestRun(t, store, orgID).Running)
	_, err = store.Claim(t.Context(), orgID, OperationSeed)
	assert.ErrorIs(t, err, ErrAlreadyRunning)
}

func TestClaim_AllowsANewRunAfterThePreviousOneFinished(t *testing.T) {
	store := newStore(t)
	orgID, lease := givenClaimedRun(t, store)
	require.NoError(t, lease.FinishFailed(t.Context(), ReasonUnknown))

	_, err := store.Claim(t.Context(), orgID, OperationSeed)

	assert.NoError(t, err, "a finished run must not block the next one")
}

func TestFinishSeeded_RecordsEntities(t *testing.T) {
	store := newStore(t)
	orgID := givenSeededOrg(t, store)

	run := expectLatestRun(t, store, orgID)
	assert.Equal(t, StatusSucceeded, run.Status)
	assert.True(t, run.Complete)
	assert.Nil(t, run.Failure)
	require.NotNil(t, run.Entities, "a successful seed records what it created")
	assert.Equal(t, demoEntities, *run.Entities)
}

func TestFinishReset_ClearsEntities(t *testing.T) {
	store := newStore(t)
	orgID := givenSeededOrg(t, store)

	lease := mustClaim(t, store, orgID, OperationReset)
	assert.Equal(t, demoEntities, lease.Entities())
	assert.False(t, expectLatestRun(t, store, orgID).Complete, "a reset in progress may have removed any of it")
	require.NoError(t, lease.FinishReset(t.Context()))

	run := expectLatestRun(t, store, orgID)
	assert.Equal(t, StatusSucceeded, run.Status)
	assert.Nil(t, run.Entities, "a completed reset leaves the org with no demo data")
	assert.Nil(t, run.Failure)
}

func TestFinishFailed_LeavesWhatAResetHadToRemove(t *testing.T) {
	store := newStore(t)
	orgID := givenSeededOrg(t, store)

	// A failed reset attempt must not make the UI think existing demo data
	// disappeared, nor that it is whole.
	require.NoError(t, mustClaim(t, store, orgID, OperationReset).FinishFailed(t.Context(), ReasonConflict))

	run := expectLatestRun(t, store, orgID)
	assert.Equal(t, StatusFailed, run.Status)
	assert.Equal(t, &Failure{Operation: OperationReset, Reason: ReasonConflict}, run.Failure)
	require.NotNil(t, run.Entities, "a failed run must not erase what a previous one recorded")
	assert.Equal(t, demoEntities, *run.Entities)
	assert.False(t, run.Complete)
}

func TestFinishFailed_LeavesWhatASeedRecorded(t *testing.T) {
	store := newStore(t)
	orgID, lease := givenClaimedRun(t, store)
	partial := Entities{EntitlementGroupSlugs: []string{"delivery"}}
	require.NoError(t, lease.Record(t.Context(), partial))
	require.NoError(t, lease.FinishFailed(t.Context(), ReasonLimitReached))

	run := expectLatestRun(t, store, orgID)
	assert.Equal(t, &Failure{Operation: OperationSeed, Reason: ReasonLimitReached}, run.Failure)
	require.NotNil(t, run.Entities)
	assert.Equal(t, partial, *run.Entities)
	assert.False(t, run.Complete)

	next := mustClaim(t, store, orgID, OperationSeed)
	assert.Equal(t, partial, next.Entities(), "a seed may start over an incomplete one")
	require.NoError(t, next.FinishSeeded(t.Context(), demoEntities))
	run = expectLatestRun(t, store, orgID)
	assert.True(t, run.Complete)
	assert.Nil(t, run.Failure)
}

// TestLatest_RowsWrittenBeforeRunsWereRecorded reads what earlier versions
// left: they stored the list of a whole dataset, or nothing.
func TestLatest_RowsWrittenBeforeRunsWereRecorded(t *testing.T) {
	list := []byte(`{"CustomerSlugs":["acme"],"FutureField":true}`)
	acme := &Entities{CustomerSlugs: []string{"acme"}}
	for name, tc := range map[string]struct {
		status   string
		age      time.Duration
		entities []byte
		want     Run
		seedErr  error
	}{
		"seeded":            {status: "succeeded", entities: list, want: Run{Entities: acme, Complete: true}, seedErr: ErrAlreadySeeded},
		"reset":             {status: "succeeded"},
		"seed failed":       {status: "failed", want: Run{Failure: &Failure{OperationSeed, ReasonUnknown}}},
		"reset failed":      {status: "failed", entities: list, want: Run{Entities: acme, Complete: true, Failure: &Failure{OperationReset, ReasonUnknown}}, seedErr: ErrAlreadySeeded},
		"seeding":           {status: "running", want: Run{Running: OperationSeed}, seedErr: ErrAlreadyRunning},
		"seed interrupted":  {status: "running", age: time.Hour, want: Run{Failure: &Failure{OperationSeed, ReasonInterrupted}}},
		"reset interrupted": {status: "running", age: time.Hour, entities: list, want: Run{Entities: acme, Complete: true, Failure: &Failure{OperationReset, ReasonInterrupted}}, seedErr: ErrAlreadySeeded},
		"resetting":         {status: "running", entities: list, want: Run{Entities: acme, Complete: true, Running: OperationReset}, seedErr: ErrAlreadyRunning},
	} {
		t.Run(name, func(t *testing.T) {
			store, orgID := newStore(t), uuid.NewString()
			putRow(t, orgID, tc.status, tc.age, tc.entities)

			tc.want.ExternalOrganizationID, tc.want.Status = orgID, Status(tc.status)
			assert.Equal(t, tc.want, expectLatestRun(t, store, orgID))

			_, err := store.Claim(t.Context(), orgID, OperationSeed)
			assert.ErrorIs(t, err, tc.seedErr)
		})
	}
}

func TestLatest_RefusesAMalformedList(t *testing.T) {
	orgID := uuid.NewString()
	putRow(t, orgID, "succeeded", 0, []byte(`{"CustomerSlugs":false}`))

	_, _, err := newStore(t).Latest(t.Context(), orgID)
	require.ErrorContains(t, err, "decode stored entities")
}
