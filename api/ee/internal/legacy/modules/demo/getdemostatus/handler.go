package getdemostatus

import (
	"context"

	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/flagcheck"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/rundb"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
)

type Handler struct {
	flags *flagcheck.Checker
	runs  *rundb.Store
}

func NewHandler(flags *flagcheck.Checker, runs *rundb.Store) *Handler {
	return &Handler{flags: flags, runs: runs}
}

// DemoStatus reports whether the caller's organization is a self-service
// demo sandbox instance, and the current state of its demo data seeding.
type DemoStatus struct {
	IsDemo  bool `json:"is_demo" doc:"Whether this organization is a self-service demo sandbox instance"`
	Seeded  bool `json:"seeded" doc:"Whether the demo data has finished seeding successfully"`
	Seeding bool `json:"seeding" doc:"Whether a demo seed run is currently in progress"`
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
		// Flagged as a demo instance but no seed run has ever started.
		return &DemoStatus{IsDemo: true}, nil
	}

	return &DemoStatus{
		IsDemo: true,
		// Entities, not Status: Status reflects the outcome of the *last*
		// operation (which may have been a reset), not whether demo data
		// actually exists right now.
		Seeded:  run.Entities != nil,
		Seeding: run.Status == rundb.StatusRunning,
	}, nil
}
