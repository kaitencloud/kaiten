package featureflag

import (
	"context"
	"time"
)

// EvaluateWithin is evaluateWithin for the tests written outside the package. A
// test about the cost limit gives the rule a deadline it cannot reach, so that
// the engine's own second is never what decides its outcome on a slow machine.
func (e *Engine) EvaluateWithin(ctx context.Context, rule string, timeout time.Duration) (bool, error) {
	return e.evaluateWithin(ctx, rule, timeout)
}
