package cloud

import (
	"context"
	"errors"
	"log/slog"
	"net/http"

	"github.com/google/uuid"
	sdk "github.com/kaitencloud/sdk-go"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/incomingwebhooks/clerk/common"
	"github.com/kaitencloud/kaiten/api/internal/kaiten"
	"github.com/kaitencloud/kaiten/api/internal/platform/auth"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	"github.com/kaitencloud/kaiten/api/internal/platform/platformidentity"
	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// The bearer comes from the configured secret, not from the Clerk request.
// Core binds its validator and facades before the callback listener serves.
type clerkDeletionPort struct {
	bearer      string
	credentials *auth.PlatformMiddleware
	platform    kaiten.Platform
}

func (p *clerkDeletionPort) DeleteOrganization(ctx context.Context, id uuid.UUID) error {
	return p.execute(ctx, "delete-organization", id, func(ctx context.Context, cl caller.PlatformCaller) error {
		return p.platform.DeleteOrganization(ctx, cl, id)
	})
}

func (p *clerkDeletionPort) DeleteMembership(ctx context.Context, org, user uuid.UUID) error {
	return p.execute(ctx, "delete-membership", org, func(ctx context.Context, cl caller.PlatformCaller) error {
		return p.platform.DeleteMembership(ctx, cl, org, user)
	})
}

func (p *clerkDeletionPort) DeleteUser(ctx context.Context, id uuid.UUID) error {
	return p.execute(ctx, "delete-user", uuid.Nil, func(ctx context.Context, cl caller.PlatformCaller) error {
		return p.platform.DeleteUser(ctx, cl, id)
	})
}

func (p *clerkDeletionPort) execute(ctx context.Context, operation string, org uuid.UUID, apply func(context.Context, caller.PlatformCaller) error) error {
	if p.credentials == nil {
		return errors.New("platform deletion port is not bound")
	}
	// Match the HTTP Platform SDK's deadline for auth and the operation.
	ctx, cancel := context.WithTimeout(ctx, sdk.DefaultTimeout)
	defer cancel()
	ctx, err := p.credentials.Resolve(ctx, p.bearer)
	if err != nil {
		return err
	}
	cl, err := caller.Platform(ctx)
	if err != nil {
		return err
	}
	// A direct call does not traverse Core's HTTP audit middleware. Retain
	// credential attribution and the Platform outcome (before mapping 404).
	status := 0
	defer func() {
		attrs := []any{
			"credential_kind", string(principal.KindPlatform), "actor", platformidentity.ExternalID,
			"platform_token_id", cl.PlatformTokenID(), "operation", operation,
			"method", http.MethodDelete, "status", status, "source", "clerk-webhook",
		}
		if org != uuid.Nil {
			attrs = append(attrs, "target_organization", org)
		}
		level := slog.LevelInfo
		if status >= http.StatusBadRequest {
			level = slog.LevelWarn
		}
		slog.Log(ctx, level, "platform credential attempted a state-changing operation", attrs...)
	}()
	err = apply(ctx, cl)
	if err == nil {
		status = http.StatusNoContent
		return nil
	}
	status = apierrors.GetHTTPStatus(err)
	if status == http.StatusNotFound {
		return common.ErrNoOp
	}
	return err
}
