package seeddemo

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

// DemoSeedResult is the body returned by POST /demo/seed.
type DemoSeedResult struct {
	Status string `json:"status" doc:"Current seed run status" example:"seeding"`
}

func (h *Handler) Handle(ctx context.Context) (*DemoSeedResult, error) {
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
		return nil, kaitenerrors.Wrap(err, kaitenerrors.KindInternal, "Demo.SeedUnavailable", "failed to look up existing seed state")
	}

	// Everything after this answer happens in the background, so a caller who
	// cannot complete the seed is told now, with nothing written yet.
	var leftover seed.Entities
	if run.Entities != nil {
		leftover = seed.Entities(*run.Entities)
	}
	if missing := seed.MissingScope(ctx, h.core, leftover, p.HasScope); missing != "" {
		return nil, kaitenerrors.Forbidden("Demo.SeedForbidden", "seeding the demo data needs a permission this caller does not hold: "+missing)
	}

	lease, err := h.runs.Claim(ctx, p.ExternalOrganizationID, rundb.OperationSeed)
	switch {
	case errors.Is(err, rundb.ErrAlreadyRunning):
		return nil, kaitenerrors.Conflict("Demo.SeedAlreadyRunning", "a demo seed/reset run is already in progress for this organization")
	case errors.Is(err, rundb.ErrAlreadySeeded):
		return nil, kaitenerrors.Conflict("Demo.AlreadySeeded", "this organization already has demo data — reset it first")
	case err != nil:
		return nil, kaitenerrors.Wrap(err, kaitenerrors.KindInternal, "Demo.SeedUnavailable", "failed to start seed run")
	}

	// The seed run outlives this request, but it must keep the caller's
	// principal and credential. context.WithoutCancel preserves those
	// values while dropping the parent's cancellation and deadline.
	//
	// Tracked via h.tracker so Server.Stop can wait for this to finish (up
	// to its own shutdown deadline) instead of the process exiting mid-run.
	// One that outlives the deadline is reported as interrupted once its
	// lease expires (see rundb.DefaultLeaseTTL).
	runCtx := context.WithoutCancel(ctx)
	h.tracker.Go(func() {
		demorun.Execute(runCtx, p.ExternalOrganizationID, rundb.OperationSeed, lease, func(ctx context.Context) error {
			return h.seed(ctx, internalOrgID, lease)
		})
	})

	return &DemoSeedResult{Status: "seeding"}, nil
}

// seed creates the dataset, after what an unfinished run left is removed, and
// keeps the lease's record in step. The organization is on the demo licence
// first: the base one does not hold the dataset.
func (h *Handler) seed(ctx context.Context, organizationID uuid.UUID, lease *rundb.Lease) error {
	if err := h.license.Use(ctx, organizationID, demolicense.Demo); err != nil {
		return err
	}
	record := func(ctx context.Context, entities seed.Entities) error {
		return lease.Record(ctx, rundb.Entities(entities))
	}
	entities, err := seed.Reseed(ctx, h.core, seed.Entities(lease.Entities()), record)
	if err != nil {
		return err
	}
	return lease.FinishSeeded(ctx, rundb.Entities(entities))
}
