package resetdemo

import (
	"context"
	"errors"

	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/background"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/rundb"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/demorun"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/seed"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/platform/principal"
)

type Handler struct {
	core    seed.Core
	flags   demorun.Flags
	runs    *rundb.Store
	tracker *background.Tracker
}

func NewHandler(core seed.Core, flags demorun.Flags, runs *rundb.Store, tracker *background.Tracker) *Handler {
	return &Handler{core: core, flags: flags, runs: runs, tracker: tracker}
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
			if err := seed.Reset(ctx, h.core, seed.Entities(lease.Entities())); err != nil {
				return err
			}
			return lease.FinishReset(ctx)
		})
	})

	return &DemoResetResult{Status: "resetting"}, nil
}

func alreadyRunning() error {
	return kaitenerrors.Conflict("Demo.ResetAlreadyRunning", "a demo seed/reset run is already in progress for this organization")
}
