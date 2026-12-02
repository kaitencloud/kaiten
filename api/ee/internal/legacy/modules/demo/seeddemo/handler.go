package seeddemo

import (
	"context"
	"errors"
	"log/slog"

	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	sdk "github.com/kaitencloud/sdk-go"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/background"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/flagcheck"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/rundb"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/demo/seed"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
)

type Handler struct {
	kaitenClient *sdk.Client
	flags        *flagcheck.Checker
	runs         *rundb.Store
	tracker      *background.Tracker
}

func NewHandler(kaitenClient *sdk.Client, flags *flagcheck.Checker, runs *rundb.Store, tracker *background.Tracker) *Handler {
	return &Handler{kaitenClient: kaitenClient, flags: flags, runs: runs, tracker: tracker}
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

	// Entitlement slugs are fixed -- seeding an org that already has demo
	// data hits a conflict partway through, same failure this whole flow
	// exists to eliminate. The frontend only shows Seed when not already
	// seeded; this is the server-side backstop for a stale client or a race.
	if run, found, err := h.runs.Latest(ctx, p.ExternalOrganizationID); err != nil {
		return nil, kaitenerrors.Wrap(err, kaitenerrors.KindInternal, "Demo.SeedUnavailable", "failed to look up existing seed state")
	} else if found && run.Entities != nil {
		return nil, kaitenerrors.Conflict("Demo.AlreadySeeded", "this organization already has demo data — reset it first")
	}

	if err := h.runs.Claim(ctx, p.ExternalOrganizationID); err != nil {
		if errors.Is(err, rundb.ErrAlreadyRunning) {
			return nil, kaitenerrors.Conflict("Demo.SeedAlreadyRunning", "a demo seed run is already in progress for this organization")
		}
		return nil, kaitenerrors.Wrap(err, kaitenerrors.KindInternal, "Demo.SeedUnavailable", "failed to start seed run")
	}

	// The seed run outlives this request, but it must keep the caller's
	// principal (and forwarded token) that a detached context.WithoutCancel
	// alone wouldn't carry forward on its own — context.WithoutCancel keeps
	// existing values, just drops the parent's cancellation/deadline.
	//
	// Tracked via h.tracker so Server.Stop can wait for this to finish (up
	// to its own shutdown deadline) instead of the process exiting mid-run
	// and leaving rundb's row stuck at status='running' until its lease
	// expires (see rundb.DefaultLeaseTTL for that separate safety net).
	runCtx := context.WithoutCancel(ctx)
	h.tracker.Go(func() { h.runSeed(runCtx, p.ExternalOrganizationID) })

	return &DemoSeedResult{Status: "seeding"}, nil
}

func (h *Handler) runSeed(ctx context.Context, externalOrgID string) {
	succeeded := false
	var entities rundb.Entities
	defer func() {
		if r := recover(); r != nil {
			slog.ErrorContext(ctx, "demo seed run panicked", "external_organization_id", externalOrgID, "panic", r)
			succeeded = false
		}

		var err error
		if succeeded {
			err = h.runs.FinishSeeded(ctx, externalOrgID, entities)
		} else {
			err = h.runs.FinishFailed(ctx, externalOrgID)
		}
		if err != nil {
			slog.ErrorContext(ctx, "failed to record demo seed run outcome", "external_organization_id", externalOrgID, "succeeded", succeeded, "error", err)
		}
	}()

	result, err := seed.Seed(ctx, h.kaitenClient)
	if err != nil {
		slog.ErrorContext(ctx, "demo seed run failed", "external_organization_id", externalOrgID, "error", err)
		return
	}

	entities = rundb.Entities(result)
	succeeded = true
	slog.InfoContext(ctx, "demo seed run succeeded", "external_organization_id", externalOrgID)
}
