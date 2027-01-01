package getdemostatus

import (
	"context"
	"time"

	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/rundb"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/demolicense"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/demorun"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/seed"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/platform/principal"
)

// askedForTimeout bounds what reading the control plane adds to the status of an
// organization where nothing was ever seeded.
const askedForTimeout = 5 * time.Second

type Handler struct {
	core    seed.Core
	flags   demorun.Flags
	runs    *rundb.Store
	license *demolicense.Keeper
}

func NewHandler(core seed.Core, flags demorun.Flags, runs *rundb.Store, license *demolicense.Keeper) *Handler {
	return &Handler{core: core, flags: flags, runs: runs, license: license}
}

// DemoStatus reports whether the caller's organization is a self-service
// demo sandbox instance, and the current state of its demo data. It is seeded,
// seeding (or resetting), or neither; then Failure says that the last run did
// not finish, and its absence that nothing was ever seeded or all was reset.
type DemoStatus struct {
	IsDemo  bool `json:"is_demo" doc:"Whether this organization is a self-service demo sandbox instance"`
	Seeded  bool `json:"seeded" doc:"Whether the whole demo dataset is there"`
	Seeding bool `json:"seeding" doc:"Whether a seed or reset run is in progress"`
	// Operation tells which one Seeding is about.
	Operation  rundb.Operation `json:"operation,omitempty" doc:"The run in progress: seed or reset"`
	Resettable bool            `json:"resettable" doc:"Whether there is demo data, whole or not, for a reset to remove"`
	Failure    *Failure        `json:"failure,omitempty" doc:"The last run, when it failed or was interrupted"`
	// DataRemoved is the one state no run leads to. Only a deployment that
	// moves licences looks for it.
	DataRemoved bool `json:"data_removed,omitempty" doc:"Whether part of the demo dataset was deleted by hand since it was seeded, which put the organization back on the base licence. Seeding again restores both"`
	// SeedOnOpen is for whoever opens the organization first. It is false for
	// good once any run has started, however it ended.
	SeedOnOpen bool `json:"seed_on_open,omitempty" doc:"Whether the console should start the seed by itself: the organization's customer asked for this demo, and nothing was ever seeded in it"`
}

// Failure is a run that did not finish.
type Failure struct {
	Operation rundb.Operation `json:"operation" doc:"What the run was doing: seed or reset"`
	Reason    rundb.Reason    `json:"reason" doc:"Why it stopped: interrupted, session_expired, forbidden, limit_reached, conflict, unavailable or unknown"`
}

// FromRun is the status of a demo organization whose latest run is run, the
// zero Run when it never had one.
func FromRun(run rundb.Run) *DemoStatus {
	status := &DemoStatus{
		IsDemo: true,
		// Entities, not Status: Status reflects the outcome of the *last*
		// operation (which may have been a reset), not whether demo data
		// actually exists right now.
		Seeded:     run.Entities != nil && run.Complete,
		Seeding:    run.Running != "",
		Operation:  run.Running,
		Resettable: run.Entities != nil,

		DataRemoved: run.DataRemoved,
	}
	if run.Failure != nil {
		status.Failure = &Failure{Operation: run.Failure.Operation, Reason: run.Failure.Reason}
	}
	return status
}

func (h *Handler) Handle(ctx context.Context) (*DemoStatus, error) {
	p, ok := principal.FromContext(ctx)
	if !ok {
		return nil, kaitenerrors.Unauthorized("Demo.MissingPrincipal", "no authenticated caller in context")
	}

	internalOrgID := externalid.DeriveOrganizationID(p.ExternalOrganizationID)
	if !h.flags.IsDemo(ctx, internalOrgID) {
		return &DemoStatus{IsDemo: false}, nil
	}

	run, found, err := h.runs.Latest(ctx, p.ExternalOrganizationID)
	if err != nil {
		return nil, kaitenerrors.Wrap(err, kaitenerrors.KindInternal, "Demo.StatusUnavailable", "failed to look up seed run status")
	}
	if !found {
		status := FromRun(run)
		ctx, cancel := context.WithTimeout(ctx, askedForTimeout)
		defer cancel()
		// Unknown is no: there is the button.
		status.SeedOnOpen, _ = h.license.AskedFor(ctx, internalOrgID)
		return status, nil
	}
	return FromRun(h.checked(ctx, p.ExternalOrganizationID, internalOrgID, run)), nil
}
