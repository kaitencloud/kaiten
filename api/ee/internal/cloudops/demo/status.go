// Package demo serves the Cloud sandbox status on Core's tenant surface.
package demo

import (
	"context"
	"net/http"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/rundb"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/getdemostatus"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
)

const demoFlag = "demo-sandbox"

type statusContext struct{ context.Context }

func (statusContext) Value(any) any { return nil }

// Status is the SaaS module's own answer: one organization, one status,
// whichever listener serves it.
type Status = getdemostatus.DemoStatus

type flagSource interface {
	BooleanValue(context.Context, uuid.UUID, string) (bool, error)
}

// runReader is rundb.Store, over a connection that only reads.
type runReader interface {
	Latest(context.Context, string) (rundb.Run, bool, error)
}

// RegisterStatus serves the SaaS module's GET /api/demo/status response on the
// tenant group. This is a caller's own banner read; it requires no write scope.
func RegisterStatus(router fiber.Router, flags flagSource, runs runReader) {
	router.Get("/demo/status", func(c fiber.Ctx) error {
		c.Set(fiber.HeaderCacheControl, "no-store")
		status, err := statusForCaller(c.Context(), flags, runs)
		if err != nil {
			return err
		}
		return c.Status(http.StatusOK).JSON(status)
	})
}

func statusForCaller(ctx context.Context, flags flagSource, runs runReader) (Status, error) {
	p, ok := principal.FromContext(ctx)
	if !ok || p == nil {
		return Status{}, kaitenerrors.Unauthorized("Demo.MissingPrincipal", "no authenticated caller in context")
	}
	cl, err := caller.Organization(ctx)
	if err != nil {
		return Status{}, err
	}
	org := p.Provisioning.ExternalOrganizationID
	if org == "" || p.Provisioning.Subject == "" || cl.UserID() == uuid.Nil || externalid.DeriveOrganizationID(org) != cl.OrganizationID() {
		return Status{}, kaitenerrors.Unauthorized("Auth.MissingClaims", "Resolved caller identity is incomplete")
	}
	if flags == nil || runs == nil {
		return Status{}, kaitenerrors.Unavailable("Demo.StatusUnavailable", "demo status is not configured")
	}
	readCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	// These ports resolve their own credentials and SaaS connection. Keep
	// the deadline, not the request's principal or ambient Core context.
	isolated := statusContext{readCtx}
	on, err := flags.BooleanValue(isolated, cl.OrganizationID(), demoFlag)
	if readCtx.Err() != nil || ctx.Err() != nil {
		return Status{}, kaitenerrors.Unavailable("Demo.StatusUnavailable", "demo status read did not complete")
	}
	if err != nil || !on {
		return Status{}, nil // Legacy flag evaluation fails closed.
	}
	run, _, err := runs.Latest(isolated, org)
	if readCtx.Err() != nil || ctx.Err() != nil {
		return Status{}, kaitenerrors.Unavailable("Demo.StatusUnavailable", "demo status read did not complete")
	}
	if err != nil {
		return Status{}, kaitenerrors.Wrap(err, kaitenerrors.KindInternal, "Demo.StatusUnavailable", "failed to look up seed run status")
	}
	return *getdemostatus.FromRun(run), nil
}
