// Package demorun is what a seed run and a reset run have in common: they work
// in the background under a lease, and a run that does not finish says why.
package demorun

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"strings"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/rundb"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/seed"
)

// Flags tells whether an organization is a demo sandbox: flagcheck.Checker.
type Flags interface {
	IsDemo(ctx context.Context, internalOrgID uuid.UUID) bool
}

// Execute runs work under lease, renewed until the run ends. work finishes the
// lease itself when it succeeds; Execute records the failure when it does not,
// a panic included. work's context is canceled if the lease is lost.
func Execute(ctx context.Context, externalOrgID string, operation rundb.Operation, lease *rundb.Lease, work func(context.Context) error) {
	log := slog.With("external_organization_id", externalOrgID, "operation", operation)

	held := lease.Hold(ctx)
	err := protect(held, work)
	if err == nil {
		log.InfoContext(ctx, "demo run succeeded")
		return
	}
	// The error a lost lease leads to is the canceled call's: name the cause.
	if cause := context.Cause(held); errors.Is(cause, rundb.ErrLeaseLost) {
		err = errors.Join(cause, err)
	}

	reason := reasonFor(err)
	log.ErrorContext(ctx, "demo run failed", "reason", reason, "error", err)
	if err := lease.FinishFailed(ctx, reason); err != nil {
		log.ErrorContext(ctx, "failed to record demo run outcome", "error", err)
	}
}

func protect(ctx context.Context, work func(context.Context) error) (err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("panicked: %v", r)
		}
	}()
	return work(ctx)
}

// reasonFor is what can be shown of err.
func reasonFor(err error) rundb.Reason {
	if errors.Is(err, rundb.ErrLeaseLost) {
		return rundb.ReasonInterrupted
	}
	status, code := seed.Answer(err)
	switch {
	// <Operation>.EntitlementLimitReached, whatever the operation.
	case strings.HasSuffix(code, "LimitReached"):
		return rundb.ReasonLimitReached
	case status == http.StatusUnauthorized:
		return rundb.ReasonSessionExpired
	case status == http.StatusForbidden:
		return rundb.ReasonForbidden
	case status == http.StatusConflict:
		return rundb.ReasonConflict
	case status == http.StatusTooManyRequests, status == http.StatusBadGateway,
		status == http.StatusServiceUnavailable, status == http.StatusGatewayTimeout:
		return rundb.ReasonUnavailable
	}
	var network net.Error // A context's deadline is one too.
	if errors.As(err, &network) {
		return rundb.ReasonUnavailable
	}
	return rundb.ReasonUnknown
}
