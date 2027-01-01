package getdemostatus

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/rundb"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/demolicense"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/seed"
)

const (
	// checkEvery is how often a status read also checks that the demo data is
	// all there: a dozen reads of the organization and one of the control plane,
	// once per organization over that time, however many consoles poll.
	checkEvery = 5 * time.Minute
	// checkTimeout bounds what a check adds to the one read that makes it.
	checkTimeout = 15 * time.Second
)

// checked is run after the periodic check that the demo licence is still
// deserved, when there is one to make: it is held while all that was recorded
// exists, and the organization goes back to the base licence once part of it is
// gone. Whatever stops the check leaves things as they are, for the next one.
func (h *Handler) checked(ctx context.Context, externalOrgID string, organizationID uuid.UUID, run rundb.Run) rundb.Run {
	recorded := run.Entities != nil || run.Failure != nil
	if h.license == nil || !recorded || run.Running != "" || time.Since(run.CheckedAt) < checkEvery {
		return run
	}
	ctx, cancel := context.WithTimeout(ctx, checkTimeout)
	defer cancel()

	check, err := h.runs.BeginCheck(ctx, externalOrgID, checkEvery)
	if err != nil {
		slog.WarnContext(ctx, "demo status: check not started", "external_organization_id", externalOrgID, "error", err)
		return run
	}
	if check == nil {
		return run
	}
	if err := h.withdrawIfGone(ctx, organizationID, check); err != nil {
		// A caller who may not read everything is one of the reasons.
		slog.WarnContext(ctx, "demo status: check not completed", "external_organization_id", externalOrgID, "error", err)
	}
	after, found, err := h.runs.Latest(context.WithoutCancel(ctx), externalOrgID)
	if err != nil || !found {
		return run
	}
	return after
}

func (h *Handler) withdrawIfGone(ctx context.Context, organizationID uuid.UUID, check *rundb.Check) error {
	standing, err := h.license.Standing(ctx, organizationID)
	if err != nil {
		return err
	}
	// Nothing to take back, and what there was to say is said: by DataRemoved,
	// or by the failure of the run that left the data as it is.
	settled := standing == demolicense.Base && !check.Run.Complete
	if standing == demolicense.Other || settled {
		return nil
	}
	gone, err := h.gone(ctx, check.Run)
	if err != nil || !gone {
		return err
	}

	// From here on it is worth finishing, whoever hangs up.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), checkTimeout)
	defer cancel()
	// Under a lease, so that no seed puts the demo licence just before this
	// takes it away.
	withdrawal, err := check.Withdraw(ctx)
	if errors.Is(err, rundb.ErrAlreadyRunning) {
		return nil
	}
	if err != nil {
		return err
	}
	if err := h.license.Use(ctx, organizationID, demolicense.Base); err != nil {
		return errors.Join(err, withdrawal.Abandon(ctx))
	}
	return withdrawal.Finish(ctx)
}

// gone reports whether part of what run recorded no longer exists. After a run
// that failed before it created anything, or that a check already found gone,
// there is nothing to look for.
func (h *Handler) gone(ctx context.Context, run rundb.Run) (bool, error) {
	if run.DataRemoved || run.Entities == nil {
		return true, nil
	}
	return seed.AnyMissing(ctx, h.core, seed.Entities(*run.Entities))
}
