// Package beta adapts the existing Cloud Console beta setting to a single,
// narrow KbK mutation. It does not grant paid rights.
package beta

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/modules/instances/betamembership"
	"github.com/kaitencloud/kaiten/api/internal/platform/auth"
	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
)

const path = "/beta-features/:flagSlug"

// Writer is the typed local mutation, not a fleet HTTP client. It rechecks
// live administrator status and locks the current flag stage and binding
// through the update. It never takes a caller-selected instance.
type Writer interface {
	SetBeta(ctx context.Context, tenant, actor uuid.UUID, flagSlug string, enabled bool) error
}

var _ Writer = (*betamembership.Writer)(nil)

// Register mounts only on the trusted Core tenant group AFTER the current
// stored authorization resolver. It must not be used on provider callbacks or
// a group whose scopes come from JWT claims.
func Register(router fiber.Router, users auth.UserAuthorizationResolver, writer Writer) {
	router.Put(path, func(c fiber.Ctx) error {
		c.Set(fiber.HeaderCacheControl, "no-store")
		ctx := c.Context()
		p, ok := principal.FromContext(ctx)
		if !ok || p == nil {
			return apierrors.Unauthorized("SetBetaFeature.NoPrincipal", "no authenticated caller in context")
		}
		subject := strings.TrimSpace(p.Provisioning.Subject)
		if p.Kind != principal.KindOrganization || p.OrganizationTokenID != uuid.Nil || strings.HasPrefix(subject, "system:") {
			return apierrors.Forbidden(principal.ErrCodeWrongCredentialKind, principal.ErrMsgWrongCredentialKind)
		}
		if p.UserID == uuid.Nil || subject == "" || p.Provisioning.ExternalOrganizationID == "" ||
			p.OrganizationID != externalid.DeriveOrganizationID(p.Provisioning.ExternalOrganizationID) {
			return apierrors.Unauthorized("Auth.MissingClaims", "Resolved caller identity is incomplete")
		}
		// On this group the wildcard is emitted only by the built-in role for
		// current administrators. Custom roles/direct permissions cannot hold it.
		if !slices.Contains(p.Scopes, scope.WriteAll()) {
			return adminRequired()
		}
		slug := strings.TrimSpace(c.Params("flagSlug"))
		var req struct {
			Enabled *bool `json:"enabled"`
		}
		if err := c.Bind().Body(&req); err != nil {
			return apierrors.Validation("SetBetaFeature.InvalidBody", "invalid request body")
		}
		if req.Enabled == nil {
			return apierrors.Validation("SetBetaFeature.InvalidBody", "enabled is required")
		}
		if !betamembership.ValidFlagSlug(slug) {
			return notToggleable(slug)
		}
		if users == nil || writer == nil {
			return unavailable()
		}
		// Check the live human role without widening the already attenuated
		// request grant. Forward neither the request bearer nor a transaction
		// to the purpose-bound writer.
		writeCtx, cancel := context.WithTimeout(withoutValues{ctx}, 5*time.Second)
		defer cancel()
		grants, err := users.Resolve(writeCtx, p.OrganizationID, p.UserID)
		switch {
		case ctx.Err() != nil || writeCtx.Err() != nil:
			return unavailable()
		case apierrors.IsForbidden(err), err == nil && !slices.Contains(grants, scope.WriteAll()):
			return adminRequired()
		case err != nil:
			return unavailable()
		}
		err = writer.SetBeta(writeCtx, p.OrganizationID, p.UserID, slug, *req.Enabled)
		switch {
		case ctx.Err() != nil || writeCtx.Err() != nil:
			return unavailable()
		case err == nil:
			return c.JSON(fiber.Map{"flagSlug": slug, "enabled": *req.Enabled})
		case errors.Is(err, betamembership.ErrAdminRequired):
			return adminRequired()
		case errors.Is(err, betamembership.ErrNotToggleable):
			return notToggleable(slug)
		case errors.Is(err, betamembership.ErrNotProvisioned):
			return apierrors.NotFound("SetBetaFeature.NotProvisioned", "this organization has no account on Kaiten's control plane yet")
		case errors.Is(err, betamembership.ErrNotAccepted):
			return apierrors.Conflict("SetBetaFeature.NotAccepted", "Kaiten has not opened "+slug+" to this setting yet")
		default:
			return unavailable()
		}
	})
}

type withoutValues struct{ context.Context }

func (withoutValues) Value(any) any { return nil }

func adminRequired() error {
	return apierrors.Forbidden("SetBetaFeature.AdminRequired", "an organization administrator is required")
}

func notToggleable(slug string) error {
	return apierrors.Forbidden("SetBetaFeature.NotToggleable", "no beta that an organization turns on or off for itself is named "+slug)
}

func unavailable() error {
	return apierrors.Unavailable("SetBetaFeature.Unavailable", "Kaiten's control plane could not be reached; retry in a moment")
}
