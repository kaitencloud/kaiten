package background

import (
	"testing"

	"go.uber.org/goleak"
)

// This package exists to own goroutine lifetimes, so "did every goroutine
// actually finish" is the property under test rather than a background
// concern. goleak fails the package if one outlives the suite.
//
// Wait deliberately parks a helper goroutine on wg.Wait() and can return
// before it -- that is what returning ctx.Err() on a deadline means. The
// helper is bounded by the tracked work rather than leaked, and this is the
// check that keeps it that way.
func TestMain(m *testing.M) {
	goleak.VerifyTestMain(m)
}
