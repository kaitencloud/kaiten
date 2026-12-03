// Package onboarding contains Cloud vendor lifecycle code. The sweeper is not
// registered by the API until the installation's ownership is verified.
package onboarding

import (
	"context"
	"errors"
	"log/slog"
	"sync"
	"time"

	"github.com/google/uuid"
)

var errSweepNotJoined = errors.New("previous checkout sweeper has not been stopped and joined")

// CheckoutReconciler operates only on checkouts proven to belong to the
// deployment. It checks the current designated generation and mapped checkout
// before each external effect, and reconciles unknown results rather than
// blindly retrying cleanup. No customer-paid entitlement gates this path.
type CheckoutReconciler interface {
	ReconcileOwnedCheckouts(context.Context, uuid.UUID) error
}

// CheckoutSweeper serializes reconciliation and provides an in-process stop
// and join barrier. It is not leader election or proof that an old split pod
// is gone. Call Start only for the separately approved designated worker.
type CheckoutSweeper struct {
	deployment uuid.UUID
	interval   time.Duration
	driver     CheckoutReconciler

	mu      sync.Mutex
	running *sweepRun
}

type sweepRun struct {
	cancel context.CancelFunc
	done   chan struct{}
}

func NewCheckoutSweeper(deployment uuid.UUID, interval time.Duration, driver CheckoutReconciler) (*CheckoutSweeper, error) {
	if deployment == uuid.Nil || interval <= 0 || driver == nil {
		return nil, errors.New("checkout sweeper requires a bound deployment, interval and reconciler")
	}
	return &CheckoutSweeper{deployment: deployment, interval: interval, driver: driver}, nil
}

func (s *CheckoutSweeper) Start(processCtx context.Context) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.running != nil {
		return errSweepNotJoined
	}
	if err := processCtx.Err(); err != nil {
		return err
	}
	ctx, cancel := context.WithCancel(processCtx)
	run := &sweepRun{cancel: cancel, done: make(chan struct{})}
	s.running = run
	go s.sweep(ctx, run)
	return nil
}

func (s *CheckoutSweeper) sweep(ctx context.Context, run *sweepRun) {
	defer close(run.done)
	// As in the split worker, reconcile immediately, then once per interval.
	// Passes are synchronous; slow reconciliation never creates a second one.
	ticker := time.NewTicker(s.interval)
	defer ticker.Stop()
	for ctx.Err() == nil {
		if err := s.driver.ReconcileOwnedCheckouts(ctx, s.deployment); err != nil && ctx.Err() == nil {
			slog.WarnContext(ctx, "owned checkout reconciliation failed")
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

// Stop refuses to clear the owned run on a timeout. A timed-out owner is not
// proof of drain even if its context has been cancelled. A later successful
// join is required before a replacement can start in this process.
func (s *CheckoutSweeper) Stop(waitCtx context.Context) error {
	s.mu.Lock()
	run := s.running
	s.mu.Unlock()
	if run == nil {
		return nil
	}
	run.cancel()
	select {
	case <-run.done:
	case <-waitCtx.Done():
		return waitCtx.Err()
	}
	s.mu.Lock()
	if s.running == run {
		s.running = nil
	}
	s.mu.Unlock()
	return nil
}
