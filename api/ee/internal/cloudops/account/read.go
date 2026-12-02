// Package account owns the unpublished Cloud Plan & usage read. Nothing in
// this package registers a route or constructs a billing client.
package account

import (
	"context"
	"errors"
	"slices"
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

const (
	// ReadPath is relative to the Core tenant API, not the vendor SDK surface.
	ReadPath    = "/cloud/account/plan-usage"
	readTimeout = 5 * time.Second
	rolloutFlag = "plan-billing"
)

// ErrNoBinding means the authoritative lookup positively found no binding for
// this tenant. Missing records behind a known binding, an ambiguous binding,
// Auth/404 from unrelated services, and connectivity failures are not absence.
var ErrNoBinding = errors.New("no Cloud billing binding")

// BillingReader is a single purpose-bound operation. The credential and vendor
// boundary belong to the implementation, not to the request. On success it
// must verify the tenant's authoritative onboarding binding and read the same
// live instance/customer pair in KbK, under the configured vendor org. A slug
// match alone cannot establish ownership. Do not mint a customer session, use
// a fleet write token, or reuse entitlement readers that emit usage events.
// ReadPlanUsage must honor cancellation and enforce source-side read bounds.
// No concrete implementation is selected here.
type BillingReader interface {
	ReadPlanUsage(ctx context.Context, tenantID uuid.UUID) (BoundPlanUsage, error)
}

type rolloutReader interface {
	BooleanValue(context.Context, uuid.UUID, string) (bool, error)
}

// NewReadPlanUsage builds the unregistered GET handler. Its principal must
// come from the verified Core human sign-in / token exchange and JIT chain on
// the protected tenant listener (never a direct Core socket). users must be
// Core's current human authorization resolver, not an adapter for JWT claims,
// a cached scope set, or the organization-token authorization resolver.
func NewReadPlanUsage(users auth.UserAuthorizationResolver, rollout rolloutReader, billing BillingReader) fiber.Handler {
	return func(c fiber.Ctx) error {
		c.Set(fiber.HeaderCacheControl, "no-store")
		ctx, cancel := context.WithTimeout(c.Context(), readTimeout)
		defer cancel()

		tenantID, err := currentAdmin(ctx, users)
		if err != nil {
			return err
		}
		if len(c.Request().URI().QueryString()) != 0 || len(c.Request().Body()) != 0 {
			return apierrors.Validation("PlanUsage.UnexpectedInput", "Plan & usage does not take query or body parameters")
		}
		if rollout == nil || billing == nil {
			return unavailable()
		}
		// The downstream operations need only the tenant ID and cancellation.
		// In particular, do not give them the principal (and its original bearer)
		// or any other ambient request authority.
		readCtx := withoutValues{ctx}
		enabled, err := rollout.BooleanValue(readCtx, tenantID, rolloutFlag)
		if err != nil || ctx.Err() != nil {
			return unavailable()
		}
		if !enabled {
			return apierrors.Forbidden("PlanUsage.NotEnabled", "Plan & usage is not open to this organization")
		}
		bound, err := billing.ReadPlanUsage(readCtx, tenantID)
		switch {
		case ctx.Err() != nil:
			return unavailable()
		case errors.Is(err, ErrNoBinding):
			return apierrors.NotFound("PlanUsage.NoBinding", "This organization has no Cloud billing account")
		case err != nil:
			return unavailable()
		}
		out, ok := project(tenantID, bound)
		if !ok {
			return unavailable()
		}
		return c.JSON(out)
	}
}

func currentAdmin(ctx context.Context, users auth.UserAuthorizationResolver) (uuid.UUID, error) {
	p, ok := principal.FromContext(ctx)
	if !ok || p == nil {
		return uuid.Nil, apierrors.Unauthorized("PlanUsage.NoPrincipal", "An authenticated caller is required")
	}
	subject := strings.TrimSpace(p.Provisioning.Subject)
	if p.Kind != principal.KindOrganization || p.OrganizationTokenID != uuid.Nil || strings.HasPrefix(subject, "system:") {
		return uuid.Nil, apierrors.Forbidden(principal.ErrCodeWrongCredentialKind, principal.ErrMsgWrongCredentialKind)
	}
	externalOrg := strings.TrimSpace(p.Provisioning.ExternalOrganizationID)
	if subject == "" || externalOrg == "" || p.UserID == uuid.Nil || p.OrganizationID != externalid.DeriveOrganizationID(externalOrg) {
		return uuid.Nil, apierrors.Unauthorized("PlanUsage.IncompleteIdentity", "Resolved caller identity is incomplete")
	}
	if users == nil {
		return uuid.Nil, unavailable()
	}
	grants, err := users.Resolve(ctx, p.OrganizationID, p.UserID)
	if ctx.Err() != nil {
		return uuid.Nil, unavailable()
	}
	if apierrors.IsForbidden(err) {
		return uuid.Nil, adminRequired()
	}
	if err != nil {
		return uuid.Nil, unavailable()
	}
	// The live human resolver only returns this exact marker for the built-in
	// administrator assignment. Module-level writes or arbitrary principal
	// scopes (including a PAT's attenuated scopes) do not authorize this read.
	if !slices.Contains(grants, scope.WriteAll()) {
		return uuid.Nil, adminRequired()
	}
	return p.OrganizationID, nil
}

type withoutValues struct{ context.Context }

func (withoutValues) Value(any) any { return nil }

func adminRequired() error {
	return apierrors.Forbidden("PlanUsage.AdminRequired", "A current organization administrator is required")
}

func unavailable() error {
	return apierrors.Unavailable("PlanUsage.Unavailable", "Cloud Plan & usage is temporarily unavailable")
}
