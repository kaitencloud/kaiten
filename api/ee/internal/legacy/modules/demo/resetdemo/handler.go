package resetdemo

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

	run, found, err := h.runs.Latest(ctx, p.ExternalOrganizationID)
	if err != nil {
		return nil, kaitenerrors.Wrap(err, kaitenerrors.KindInternal, "Demo.ResetUnavailable", "failed to look up existing seed state")
	}
	if !found || run.Entities == nil {
		return nil, kaitenerrors.Conflict("Demo.NotSeeded", "this organization has no demo data to reset")
	}
	entities := *run.Entities

	if err := h.runs.Claim(ctx, p.ExternalOrganizationID); err != nil {
		if errors.Is(err, rundb.ErrAlreadyRunning) {
			return nil, kaitenerrors.Conflict("Demo.ResetAlreadyRunning", "a demo seed/reset run is already in progress for this organization")
		}
		return nil, kaitenerrors.Wrap(err, kaitenerrors.KindInternal, "Demo.ResetUnavailable", "failed to start reset run")
	}

	// Outlives this request; context.WithoutCancel keeps the caller's
	// principal/forwarded token while dropping the parent's deadline — same
	// reasoning as seeddemo's own runSeed. Tracked via h.tracker for the
	// same reason too — see that comment for the full rationale.
	runCtx := context.WithoutCancel(ctx)
	h.tracker.Go(func() { h.runReset(runCtx, p.ExternalOrganizationID, entities) })

	return &DemoResetResult{Status: "resetting"}, nil
}

func (h *Handler) runReset(ctx context.Context, externalOrgID string, entities rundb.Entities) {
	succeeded := false
	defer func() {
		if r := recover(); r != nil {
			slog.ErrorContext(ctx, "demo reset run panicked", "external_organization_id", externalOrgID, "panic", r)
			succeeded = false
		}

		var err error
		if succeeded {
			err = h.runs.FinishReset(ctx, externalOrgID)
		} else {
			err = h.runs.FinishFailed(ctx, externalOrgID)
		}
		if err != nil {
			slog.ErrorContext(ctx, "failed to record demo reset run outcome", "external_organization_id", externalOrgID, "succeeded", succeeded, "error", err)
		}
	}()

	if err := seed.Reset(ctx, h.kaitenClient, seed.Entities(entities)); err != nil {
		slog.ErrorContext(ctx, "demo reset run failed", "external_organization_id", externalOrgID, "error", err)
		return
	}

	succeeded = true
	slog.InfoContext(ctx, "demo reset run succeeded", "external_organization_id", externalOrgID)
}
