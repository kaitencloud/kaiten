package demo

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/platform/auth"
	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
)

const maxSeedClaimLifetime = 30 * time.Minute

var (
	ErrSeedAlreadyOwned   = errors.New("existing demo data must be reset first")
	ErrSeedAlreadyRunning = errors.New("a demo run is already active")
	ErrSeedDenied         = errors.New("demo seed authority no longer holds")
)

// SeedStartRequest is made only from a live human tenant identity. It is a
// stable reference, not an authority snapshot or a bearer. The detached
// lifecycle may not outlive the configured cap for this claim.
type SeedStartRequest struct {
	Actor, Organization uuid.UUID
	ExternalOrg         string
	LatestEnd           time.Time
}

type SeedStartReceipt struct {
	Request             SeedStartRequest
	Attempt, Generation uuid.UUID
	ValidUntil          time.Time
}

// SeedStarter checks current sandbox/actor authority before claiming, without
// keeping a SaaS transaction open across Core or provider reads. The store
// atomically checks its local fence and exact prior ownership with the claim.
// Success means a committed, dispatchable claim. Never reclaim on elapsed
// time or infer another grant on a lost reply. The later worker must refresh authorization
// before every protected step: first as the initiating actor, then, only after
// a reviewed bounded delegation, as the exact scoped Ops Team service account.
// Do not take over a service account/token merely by matching a name or slug.
// No bearer, general system persona or provider credential enters this port.
type SeedStarter interface {
	ClaimSeed(context.Context, SeedStartRequest) (SeedStartReceipt, error)
}

// RegisterSeedStart is an unmounted tenant HTTP candidate. The original API
// answers 202 with {status:"seeding"}; do not enable until both the durable
// claim and Ops Team delegation/worker and split drain proofs are in place.
// lifetime is an explicit bound, not a lease or permission to take over work.
func RegisterSeedStart(tenant fiber.Router, users auth.UserAuthorizationResolver, flags flagSource, starter SeedStarter, lifetime time.Duration) {
	tenant.Post("/demo/seed", func(c fiber.Ctx) error {
		c.Set(fiber.HeaderCacheControl, "no-store")
		p, ok := principal.FromContext(c.Context())
		if !ok || p == nil {
			return apierrors.Unauthorized("Demo.MissingPrincipal", "No authenticated caller in context")
		}
		externalOrg := p.Provisioning.ExternalOrganizationID
		subject := strings.TrimSpace(p.Provisioning.Subject)
		if p.Kind != principal.KindOrganization || p.OrganizationTokenID != uuid.Nil || strings.HasPrefix(subject, "system:") {
			return apierrors.Forbidden(principal.ErrCodeWrongCredentialKind, principal.ErrMsgWrongCredentialKind)
		}
		if subject == "" || externalOrg == "" || p.UserID == uuid.Nil || p.OrganizationID != externalid.DeriveOrganizationID(externalOrg) {
			return apierrors.Unauthorized("Demo.MissingPrincipal", "Resolved caller identity is incomplete")
		}
		if len(c.BodyRaw()) != 0 || len(c.Request().URI().QueryString()) != 0 {
			return apierrors.Validation("Demo.UnexpectedInput", "Demo seed does not take query or body parameters")
		}
		if users == nil || flags == nil || starter == nil || lifetime <= 0 || lifetime > maxSeedClaimLifetime {
			return seedUnavailable()
		}
		ctx, cancel := context.WithTimeout(c.Context(), 5*time.Second)
		defer cancel()
		grants, err := users.Resolve(ctx, p.OrganizationID, p.UserID)
		switch {
		case ctx.Err() != nil:
			return seedUnavailable()
		case apierrors.IsForbidden(err):
			return seedDenied()
		case err != nil:
			return seedUnavailable()
		case !scope.HasScope(grants, scope.Write(scope.Tokens)):
			return seedDenied()
		}
		isolatedCtx := seedContext{ctx}
		isDemo, err := flags.BooleanValue(isolatedCtx, p.OrganizationID, demoFlag)
		if err != nil || ctx.Err() != nil {
			return seedUnavailable()
		}
		if !isDemo {
			return apierrors.Forbidden("Demo.NotDemoInstance", "This organization is not a demo sandbox instance")
		}
		req := SeedStartRequest{Actor: p.UserID, Organization: p.OrganizationID, ExternalOrg: externalOrg,
			LatestEnd: time.Now().UTC().Add(lifetime).Truncate(time.Microsecond)}
		receipt, err := starter.ClaimSeed(isolatedCtx, req)
		switch {
		case ctx.Err() != nil:
			return seedUnavailable()
		case errors.Is(err, ErrSeedAlreadyOwned):
			return apierrors.Conflict("Demo.AlreadySeeded", "This organization already has demo data; reset it first")
		case errors.Is(err, ErrSeedAlreadyRunning):
			return apierrors.Conflict("Demo.SeedAlreadyRunning", "A demo seed run is already in progress for this organization")
		case errors.Is(err, ErrSeedDenied):
			return seedDenied()
		case err != nil || !sameSeedRequest(receipt.Request, req) || receipt.Attempt == uuid.Nil || receipt.Generation == uuid.Nil ||
			!receipt.ValidUntil.After(time.Now()) || receipt.ValidUntil.After(req.LatestEnd):
			return seedUnavailable()
		default:
			return c.Status(fiber.StatusAccepted).JSON(fiber.Map{"status": "seeding"})
		}
	})
}

func sameSeedRequest(got, want SeedStartRequest) bool {
	return got.Actor == want.Actor && got.Organization == want.Organization && got.ExternalOrg == want.ExternalOrg &&
		got.LatestEnd.Equal(want.LatestEnd)
}

type seedContext struct{ context.Context }

func (seedContext) Value(any) any { return nil }

func seedDenied() error {
	return apierrors.Forbidden("Demo.SeedNotAuthorized", "Current authority is required to seed this sandbox")
}

func seedUnavailable() error {
	return apierrors.Unavailable("Demo.SeedUnavailable", "Demo seed could not be started or confirmed")
}
