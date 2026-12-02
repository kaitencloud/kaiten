package plansession

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/gofiber/fiber/v3"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
)

// errNotFound is a KbK read that found nothing.
var errNotFound = errors.New("not found on kbk")

// kbk is what minting a session reads and writes on KbK.
type kbk interface {
	// instanceCustomer is the slug of the customer of the KbK instance slug.
	instanceCustomer(ctx context.Context, instanceSlug string) (string, error)
	createSession(ctx context.Context, customerSlug, instanceSlug string, ttl time.Duration) (Session, error)
}

// Handler serves POST /plan/session.
type Handler struct {
	flags flagChecker
	kbk   kbk
}

// Session is what the console receives: the kst_ the React SDK sends, and when
// to ask for the next one.
type Session struct {
	Token     string    `json:"token"`
	ExpiresAt time.Time `json:"expiresAt"`
}

// CreateSession mints a KbK customer session for the caller's own organization.
func (h *Handler) CreateSession(c fiber.Ctx) error {
	ctx := c.Context()
	p, ok := principal.FromContext(ctx)
	if !ok {
		return kaitenerrors.Unauthorized("CreatePlanSession.NoPrincipal", "no authenticated caller in context")
	}
	organizationID := externalid.DeriveOrganizationID(p.ExternalOrganizationID)

	if !h.flags.IsPlanBilling(ctx, organizationID) {
		return kaitenerrors.Forbidden("CreatePlanSession.NotEnabled", "Plan & usage is not open to this organization")
	}

	// The organization's KbK instance is the one its id names (§18.1), and
	// its customer is the one the session acts for.
	instanceSlug := organizationID.String()
	customerSlug, err := h.kbk.instanceCustomer(ctx, instanceSlug)
	if errors.Is(err, errNotFound) {
		return kaitenerrors.NotFound("CreatePlanSession.NotProvisioned",
			"this organization has no subscription account on Kaiten's billing yet")
	}
	if err != nil {
		slog.ErrorContext(ctx, "plan session: the organization's KbK instance could not be read",
			"organizationId", organizationID, "error", err)

		return kaitenerrors.Unavailable("CreatePlanSession.Unavailable", "Kaiten's billing could not be reached; retry in a moment")
	}

	session, err := h.kbk.createSession(ctx, customerSlug, instanceSlug, sessionTTL)
	if err != nil {
		slog.ErrorContext(ctx, "plan session: KbK refused or could not mint the customer session",
			"organizationId", organizationID, "customerSlug", customerSlug, "error", err)

		return kaitenerrors.Unavailable("CreatePlanSession.Unavailable", "Kaiten's billing could not be reached; retry in a moment")
	}

	// A bearer token: no cache, shared or private, may keep it.
	c.Set(fiber.HeaderCacheControl, "no-store")

	return c.Status(fiber.StatusCreated).JSON(session)
}
