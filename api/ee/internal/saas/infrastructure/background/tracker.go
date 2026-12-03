// Package background tracks fire-and-forget goroutines launched from an
// HTTP handler (a request returns immediately while the real work
// continues, e.g. demo/seeddemo's seed run) so the server's shutdown path
// can wait for them to finish, bounded by its own shutdown deadline,
// instead of the process exiting mid-run and leaving state stuck.
package background

import (
	"context"
	"sync"
)

// Tracker counts in-flight goroutines started via Go so Wait can block
// until they finish or a deadline passes.
type Tracker struct {
	wg sync.WaitGroup
}

// NewTracker creates an empty Tracker.
func NewTracker() *Tracker {
	return &Tracker{}
}

// Go runs fn in a new goroutine tracked by t. fn is responsible for its own
// panic recovery and context handling — Go only tracks completion, it does
// not recover panics on fn's behalf, so a panicking fn still crashes the
// process as it would with a bare `go fn()`.
func (t *Tracker) Go(fn func()) {
	t.wg.Add(1)
	go func() {
		defer t.wg.Done()
		fn()
	}()
}

// Wait blocks until every goroutine started via Go has finished, or until
// ctx is done, whichever comes first. A non-nil error means the deadline
// was hit with work still in flight — the caller decides how to treat an
// incomplete drain (typically: log and proceed with shutdown anyway, since
// refusing to exit would only trade one failure mode for another).
func (t *Tracker) Wait(ctx context.Context) error {
	done := make(chan struct{})
	go func() {
		t.wg.Wait()
		close(done)
	}()

	select {
	case <-done:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}
