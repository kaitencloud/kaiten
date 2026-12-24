package rundb

import (
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func mustCheck(t *testing.T, store *Store, orgID string) *Check {
	t.Helper()

	check, err := store.BeginCheck(t.Context(), orgID, time.Hour)
	require.NoError(t, err)
	require.NotNil(t, check, "a check is due")
	return check
}

func noCheck(t *testing.T, store *Store, orgID string) {
	t.Helper()

	check, err := store.BeginCheck(t.Context(), orgID, time.Hour)
	require.NoError(t, err)
	require.Nil(t, check)
}

func TestBeginCheck_OncePerPeriod(t *testing.T) {
	store := newStore(t)
	orgID := givenSeededOrg(t, store)
	require.Zero(t, expectLatestRun(t, store, orgID).CheckedAt)

	check := mustCheck(t, store, orgID)
	assert.Equal(t, demoEntities, *check.Run.Entities)
	assert.True(t, check.Run.Complete)
	noCheck(t, store, orgID)

	run := expectLatestRun(t, store, orgID)
	assert.WithinDuration(t, time.Now(), run.CheckedAt, time.Minute)
	assert.True(t, run.Complete, "a check changes nothing of the record")
	assert.Equal(t, StatusSucceeded, run.Status)

	// A period of less than none: the last check is always too old.
	again, err := store.BeginCheck(t.Context(), orgID, -time.Minute)
	require.NoError(t, err)
	assert.NotNil(t, again)
}

func TestBeginCheck_IsForOneCaller(t *testing.T) {
	store := newStore(t)
	orgID := givenSeededOrg(t, store)

	var won atomic.Int32
	var callers sync.WaitGroup
	for range 8 {
		callers.Go(func() {
			check, err := store.BeginCheck(t.Context(), orgID, time.Hour)
			assert.NoError(t, err)
			if check != nil {
				won.Add(1)
			}
		})
	}
	callers.Wait()
	assert.EqualValues(t, 1, won.Load())
}

func TestBeginCheck_NothingToCheck(t *testing.T) {
	store := newStore(t)
	noCheck(t, store, uuid.NewString())

	running, _ := givenClaimedRun(t, store)
	noCheck(t, store, running)

	reset := givenSeededOrg(t, store)
	require.NoError(t, mustClaim(t, store, reset, OperationReset).FinishReset(t.Context()))
	noCheck(t, store, reset)
}

func TestWithdraw_RecordsAWholeDatasetAsRemoved(t *testing.T) {
	store := newStore(t)
	orgID := givenSeededOrg(t, store)
	withdrawal, err := mustCheck(t, store, orgID).Withdraw(t.Context())
	require.NoError(t, err)

	for _, during := range []bool{true, false} {
		if during {
			_, err = store.Claim(t.Context(), orgID, OperationSeed)
			require.ErrorIs(t, err, ErrAlreadyRunning)
		} else {
			require.NoError(t, withdrawal.Finish(t.Context()))
		}
		run := expectLatestRun(t, store, orgID)
		assert.True(t, run.DataRemoved)
		assert.False(t, run.Complete)
		assert.Empty(t, run.Running, "it is no seed and no reset")
		assert.Nil(t, run.Failure)
		require.NotNil(t, run.Entities)
		assert.Equal(t, demoEntities, *run.Entities)
	}
	noCheck(t, store, orgID)

	// A seed starts over what is left, and what the check said is over.
	lease := mustClaim(t, store, orgID, OperationSeed)
	assert.Equal(t, demoEntities, lease.Entities())
	run := expectLatestRun(t, store, orgID)
	assert.False(t, run.DataRemoved)
	assert.Zero(t, run.CheckedAt)
	require.NoError(t, lease.FinishSeeded(t.Context(), demoEntities))
	assert.True(t, expectLatestRun(t, store, orgID).Complete)
}

func TestWithdraw_AbandonedLeavesTheRecordAsItWas(t *testing.T) {
	store := newStore(t)
	orgID := givenSeededOrg(t, store)
	check := mustCheck(t, store, orgID)
	before := expectLatestRun(t, store, orgID)
	withdrawal, err := check.Withdraw(t.Context())
	require.NoError(t, err)
	require.NoError(t, withdrawal.Abandon(t.Context()))
	assert.Equal(t, before, expectLatestRun(t, store, orgID))
}

func TestWithdraw_KeepsAFailureAndAddsNothingToIt(t *testing.T) {
	store := newStore(t)
	for name, given := range map[string]func(t *testing.T) (string, *Failure){
		"a failed seed": func(t *testing.T) (string, *Failure) {
			orgID, lease := givenClaimedRun(t, store)
			require.NoError(t, lease.Record(t.Context(), demoEntities))
			require.NoError(t, lease.FinishFailed(t.Context(), ReasonLimitReached))
			return orgID, &Failure{OperationSeed, ReasonLimitReached}
		},
		"an interrupted reset": func(t *testing.T) (string, *Failure) {
			orgID := uuid.NewString()
			putRow(t, orgID, "running", time.Hour, []byte(`{"CustomerSlugs":["acme"],"Incomplete":true,"Run":{"Owner":"gone","Operation":"reset"}}`))
			return orgID, &Failure{OperationReset, ReasonInterrupted}
		},
	} {
		t.Run(name, func(t *testing.T) {
			orgID, failure := given(t)
			withdrawal, err := mustCheck(t, store, orgID).Withdraw(t.Context())
			require.NoError(t, err)
			require.NoError(t, withdrawal.Finish(t.Context()))

			run := expectLatestRun(t, store, orgID)
			assert.Equal(t, failure, run.Failure)
			assert.False(t, run.DataRemoved)
			assert.NotNil(t, run.Entities)
		})
	}
}

// What a check found is out of date as soon as anything runs, even once it has
// finished and left a dataset as whole as the one checked.
func TestWithdraw_YieldsToARunStartedSinceTheCheck(t *testing.T) {
	store := newStore(t)
	orgID := givenSeededOrg(t, store)
	check := mustCheck(t, store, orgID)

	reset := mustClaim(t, store, orgID, OperationReset)
	_, err := check.Withdraw(t.Context())
	require.ErrorIs(t, err, ErrAlreadyRunning)
	require.NoError(t, reset.FinishReset(t.Context()))
	require.NoError(t, mustClaim(t, store, orgID, OperationSeed).FinishSeeded(t.Context(), demoEntities))

	_, err = check.Withdraw(t.Context())
	require.ErrorIs(t, err, ErrAlreadyRunning)
	assert.True(t, expectLatestRun(t, store, orgID).Complete)
}

// A process that dies between the two halves of a withdrawal leaves what the
// check found on record, and the rest to the next one.
func TestWithdraw_CutShort(t *testing.T) {
	store := newStore(t)
	orgID := givenSeededOrg(t, store)
	_, err := mustCheck(t, store, orgID).Withdraw(t.Context())
	require.NoError(t, err)

	run := expectLatestRun(t, lateStore(), orgID)
	assert.True(t, run.DataRemoved)
	assert.Nil(t, run.Failure)

	check, err := lateStore().BeginCheck(t.Context(), orgID, -time.Minute)
	require.NoError(t, err)
	require.NotNil(t, check)
	assert.True(t, check.Run.DataRemoved)
}
