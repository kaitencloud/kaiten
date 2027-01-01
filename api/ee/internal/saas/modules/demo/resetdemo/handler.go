package resetdemo

import (
	"context"
	"errors"

	"github.com/google/uuid"

	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/background"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/rundb"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/demolicense"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/demorun"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/seed"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/platform/principal"
)

type Handler struct {
	core    seed.Core
	flags   demorun.Flags
	runs    *rundb.Store
	license *demolicense.Keeper
	tracker *background.Tracker
}

func NewHandler(core seed.Core, flags demorun.Flags, runs *rundb.Store, license *demolicense.Keeper, tracker *background.Tracker) *Handler {
	return &Handler{core: core, flags: flags, runs: runs, license: license, tracker: tracker}
}

// DemoResetResult is the body returned by POST /demo/reset.
type DemoResetResult struct {
	Status string `json:"status" doc:"Current reset run status" example:"resetting"`
}

func (h *Handler) Handle(ctx context.Context) (*DemoResetResult, error) {
	p, ok := principal.FromContext(ctx)
	if !ok {
		return nil, kaitenerrors.Unauthorized("Demo.MissingPrincipal", "no authenticated caller in context")
	}

	internalOrgID := externalid.DeriveOrganizationID(p.ExternalOrganizationID)
	if !h.flags.IsDemo(ctx, internalOrgID) {
		return nil, kaitenerrors.Forbidden("Demo.NotDemoInstance", "this organization is not a demo sandbox instance")
	}

	run, _, err := h.runs.Latest(ctx, p.ExternalOrganizationID)
	if err != nil {
		return nil, kaitenerrors.Wrap(err, kaitenerrors.KindInternal, "Demo.ResetUnavailable", "failed to look up existing seed state")
	}
	// Asked before what is recorded: a run in progress may not have recorded
	// anything yet.
	if run.Running != "" {
		return nil, alreadyRunning()
	}
	if run.Entities == nil {
		return nil, kaitenerrors.Conflict("Demo.NotSeeded", "this organization has no demo data to reset")
	}
	// As for a seed, what the caller cannot do is said before anything is
	// removed.
	if missing := seed.MissingResetScope(seed.Entities(*run.Entities), p.HasScope); missing != "" {
		return nil, kaitenerrors.Forbidden("Demo.ResetForbidden", "resetting the demo data needs a permission this caller does not hold: "+missing)
	}

	lease, err := h.runs.Claim(ctx, p.ExternalOrganizationID, rundb.OperationReset)
	if err != nil {
		if errors.Is(err, rundb.ErrAlreadyRunning) {
			return nil, alreadyRunning()
		}
		return nil, kaitenerrors.Wrap(err, kaitenerrors.KindInternal, "Demo.ResetUnavailable", "failed to start reset run")
	}

	// Outlives this request; context.WithoutCancel keeps the caller's
	// principal/forwarded token while dropping the parent's deadline, and
	// h.tracker lets the server wait for it — same reasoning as seeddemo's.
	runCtx := context.WithoutCancel(ctx)
	h.tracker.Go(func() {
		demorun.Execute(runCtx, p.ExternalOrganizationID, rundb.OperationReset, lease, func(ctx context.Context) error {
			return h.reset(ctx, internalOrgID, lease)
		})
	})

	return &DemoResetResult{Status: "resetting"}, nil
}

// reset removes what is recorded, then puts the organization back on the base
// licence. The removal is done on the demo one, where a check may have taken the
// organization off it: the control plane refuses a decrement that leaves a
// counter above its limit, so deletions made on the base licence would not be
// counted, and the organization would stay charged for what it no longer has.
func (h *Handler) reset(ctx context.Context, organizationID uuid.UUID, lease *rundb.Lease) error {
	if err := h.license.Use(ctx, organizationID, demolicense.Demo); err != nil {
		return err
	}
	if err := seed.Reset(ctx, h.core, seed.Entities(lease.Entities())); err != nil {
		return err
	}
	// Before the run is recorded as done: a licence that could not be put back
	// is a reset to run again, with nothing left to remove.
	if err := h.license.Use(ctx, organizationID, demolicense.Base); err != nil {
		return err
	}
	return lease.FinishReset(ctx)
}

func alreadyRunning() error {
	return kaitenerrors.Conflict("Demo.ResetAlreadyRunning", "a demo seed/reset run is already in progress for this organization")
}
