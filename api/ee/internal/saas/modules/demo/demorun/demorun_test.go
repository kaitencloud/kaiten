package demorun

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"testing/synctest"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/rundb"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/rundb/rundbtest"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
	sdk "github.com/kaitencloud/sdk-go"
)

const org = "org_demo"

func newRun(t *testing.T) (*rundbtest.Memory, *rundb.Store, *rundb.Lease) {
	t.Helper()
	table := rundbtest.New()
	store := rundb.New(table, rundb.DefaultLeaseTTL)
	lease, err := store.Claim(t.Context(), org, rundb.OperationSeed)
	require.NoError(t, err)
	return table, store, lease
}

func latest(t *testing.T, store *rundb.Store) rundb.Run {
	t.Helper()
	run, _, err := store.Latest(t.Context(), org)
	require.NoError(t, err)
	return run
}

// wait sleeps as a run at work does: until d, or until its context is canceled.
func wait(ctx context.Context, d time.Duration) error {
	select {
	case <-time.After(d):
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// TestExecute_ALongRunKeepsItsLease works for ten leases without recording
// anything, as a seed replaying usage does.
func TestExecute_ALongRunKeepsItsLease(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		_, store, lease := newRun(t)
		Execute(t.Context(), org, rundb.OperationSeed, lease, func(ctx context.Context) error {
			for range 100 {
				if err := wait(ctx, rundb.DefaultLeaseTTL/10); err != nil {
					return err
				}
				assert.Equal(t, rundb.OperationSeed, latest(t, store).Running)
				_, err := store.Claim(t.Context(), org, rundb.OperationReset)
				assert.ErrorIs(t, err, rundb.ErrAlreadyRunning)
			}
			return lease.FinishSeeded(ctx, rundb.Entities{CustomerSlugs: []string{"acme"}})
		})
		run := latest(t, store)
		assert.True(t, run.Complete)
		assert.Nil(t, run.Failure)
	})
}

// TestExecute_StopsWhenAnotherRunHoldsTheRow is a process that stood still for
// longer than its lease while another one took over.
func TestExecute_StopsWhenAnotherRunHoldsTheRow(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		table, store, lease := newRun(t)
		row := table.Row(org)
		row.StartedAt = row.StartedAt.Add(-time.Hour)
		table.Put(org, row)
		_, err := store.Claim(t.Context(), org, rundb.OperationReset)
		require.NoError(t, err)

		started := time.Now()
		Execute(t.Context(), org, rundb.OperationSeed, lease, func(ctx context.Context) error {
			return wait(ctx, time.Hour)
		})
		assert.LessOrEqual(t, time.Since(started), rundb.DefaultLeaseTTL)
		assert.Equal(t, rundb.OperationReset, latest(t, store).Running, "the other run's row is left alone")
	})
}

// TestExecute_StopsBeforeItsLeaseExpiresUnrenewed: with the table out of reach
// a run cannot know that nobody took its row, so it does not outlast its lease.
func TestExecute_StopsBeforeItsLeaseExpiresUnrenewed(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		table, store, lease := newRun(t)
		table.Fail(errors.New("connection refused"))
		started := time.Now()
		Execute(t.Context(), org, rundb.OperationSeed, lease, func(ctx context.Context) error {
			err := wait(ctx, time.Hour)
			table.Fail(nil)
			return err
		})
		assert.Less(t, time.Since(started), rundb.DefaultLeaseTTL)
		assert.Equal(t, &rundb.Failure{Operation: rundb.OperationSeed, Reason: rundb.ReasonInterrupted}, latest(t, store).Failure)
	})
}

func TestExecute_OutlivesAShortOutage(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		table, store, lease := newRun(t)
		Execute(t.Context(), org, rundb.OperationSeed, lease, func(ctx context.Context) error {
			table.Fail(errors.New("connection refused"))
			if err := wait(ctx, rundb.DefaultLeaseTTL/3); err != nil {
				return err
			}
			table.Fail(nil)
			if err := wait(ctx, 2*rundb.DefaultLeaseTTL); err != nil {
				return err
			}
			return lease.FinishSeeded(ctx, rundb.Entities{})
		})
		assert.True(t, latest(t, store).Complete)
	})
}

func TestExecute_RecordsWhyARunFailed(t *testing.T) {
	refused := func(err *apierrors.Error) error { return fmt.Errorf(`create customer "acme": %w`, err) }
	for want, failure := range map[rundb.Reason]func() error{
		rundb.ReasonLimitReached: func() error {
			return refused(apierrors.Conflict("CreateCustomer.EntitlementLimitReached", "limit reached"))
		},
		rundb.ReasonConflict:       func() error { return refused(apierrors.Conflict("CreateCustomer.SlugConflict", "taken")) },
		rundb.ReasonForbidden:      func() error { return refused(apierrors.Forbidden("Auth.MissingScope", "missing")) },
		rundb.ReasonSessionExpired: func() error { return &sdk.Error{StatusCode: 401, Code: "Auth.InvalidToken"} },
		rundb.ReasonUnavailable:    func() error { return fmt.Errorf("list: %w", context.DeadlineExceeded) },
		rundb.ReasonUnknown:        func() error { panic("a secret detail") },
	} {
		t.Run(string(want), func(t *testing.T) {
			table, store, lease := newRun(t)
			Execute(t.Context(), org, rundb.OperationSeed, lease, func(ctx context.Context) error {
				require.NoError(t, lease.Record(ctx, rundb.Entities{CustomerSlugs: []string{"acme"}}))
				return failure()
			})
			run := latest(t, store)
			assert.Equal(t, &rundb.Failure{Operation: rundb.OperationSeed, Reason: want}, run.Failure)
			assert.Equal(t, []string{"acme"}, run.Entities.CustomerSlugs)
			assert.NotContains(t, string(table.Row(org).Entities), "secret", "only the reason is stored")
		})
	}
}
