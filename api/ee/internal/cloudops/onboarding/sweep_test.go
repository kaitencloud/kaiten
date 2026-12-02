package onboarding

import (
	"context"
	"testing"
	"testing/synctest"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

type sweepFunc func(context.Context, uuid.UUID) error

func (f sweepFunc) ReconcileOwnedCheckouts(ctx context.Context, deployment uuid.UUID) error {
	return f(ctx, deployment)
}

func TestCheckoutSweeperCannotReplaceAnUnjoinedRun(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		deployment := uuid.New()
		started := make(chan uuid.UUID, 2)
		release := make(chan struct{})
		s, err := NewCheckoutSweeper(deployment, time.Minute, sweepFunc(func(_ context.Context, id uuid.UUID) error {
			started <- id
			// A provider or driver still in flight must not be treated as
			// joined just because the process context has been cancelled.
			<-release
			return nil
		}))
		require.NoError(t, err)
		require.NoError(t, s.Start(t.Context()))
		require.Equal(t, deployment, <-started)
		require.ErrorIs(t, s.Start(t.Context()), errSweepNotJoined)

		wait, cancel := context.WithTimeout(t.Context(), time.Second)
		defer cancel()
		require.ErrorIs(t, s.Stop(wait), context.DeadlineExceeded)
		require.ErrorIs(t, s.Start(t.Context()), errSweepNotJoined)
		close(release)
		synctest.Wait()
		// Even a completed run must be joined before a replacement starts.
		require.ErrorIs(t, s.Start(t.Context()), errSweepNotJoined)
		require.NoError(t, s.Stop(t.Context()))
		require.NoError(t, s.Start(t.Context()))
		require.Equal(t, deployment, <-started)
		require.NoError(t, s.Stop(t.Context()))
	})
}

func TestCheckoutSweeperRunsImmediatelyAndPeriodicallyUntilStopped(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		const period = time.Minute
		passes := make(chan struct{}, 4)
		s, err := NewCheckoutSweeper(uuid.New(), period, sweepFunc(func(context.Context, uuid.UUID) error {
			passes <- struct{}{}
			return nil
		}))
		require.NoError(t, err)
		require.NoError(t, s.Start(t.Context()))
		synctest.Wait()
		require.Len(t, passes, 1)
		time.Sleep(period)
		synctest.Wait()
		require.Len(t, passes, 2)
		require.NoError(t, s.Stop(t.Context()))
		time.Sleep(period)
		require.Len(t, passes, 2)
	})
}
