package subscriptions

import (
	"context"
	"errors"
	"strings"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/ee/internal/outboundwebhooks/delivery"
	"github.com/kaitencloud/kaiten/api/internal/platform/auth"
	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
)

// OwnedResendTarget resolves the trusted installation/provider mapping and
// canonical endpoint inside the tenant's provider application. The message
// is already a canonical msg_ identifier. Do not use a caller credential,
// generic proxy, wildcard provider credential, or paid effect here.
// Explicit absence or mismatch may be reported as ErrResendNotAuthorized;
// uncertainty and provider errors must never be used as proof of ownership.
type OwnedResendTarget interface {
	ResolveOwnedResendTarget(ctx context.Context, org uuid.UUID, endpoint, message string) (delivery.ResendTarget, error)
}

// CurrentResendResolver refreshes stored authority on every call, including
// matching replays and immediately after intent. Use Core's human grant
// resolver, not token grants or a cached snapshot. It requires the trusted,
// provisioned human identity produced by Core's tenant auth middleware.
// There is no serving composition until the owned-target driver is provided.
type CurrentResendResolver struct {
	Users   auth.UserAuthorizationResolver
	Targets OwnedResendTarget
}

var _ delivery.ResendResolver = CurrentResendResolver{}

func (r CurrentResendResolver) AuthorizeResend(ctx context.Context, req delivery.ResendRequest) (delivery.ResendTarget, error) {
	p, err := resendActor(ctx)
	if err != nil || p.UserID != req.Actor || p.OrganizationID != req.Organization ||
		!endpointID.MatchString(req.Endpoint) || !strings.HasPrefix(req.Message, "msg_") || !endpointID.MatchString(req.Message) {
		return delivery.ResendTarget{}, delivery.ErrResendNotAuthorized
	}
	if r.Users == nil || r.Targets == nil || ctx.Err() != nil {
		return delivery.ResendTarget{}, delivery.ErrResendUnavailable
	}
	grants, err := r.Users.Resolve(ctx, req.Organization, req.Actor)
	switch {
	case ctx.Err() != nil:
		return delivery.ResendTarget{}, delivery.ErrResendUnavailable
	case apierrors.IsForbidden(err):
		return delivery.ResendTarget{}, delivery.ErrResendNotAuthorized
	case err != nil:
		return delivery.ResendTarget{}, delivery.ErrResendUnavailable
	case !scope.HasScope(grants, scope.Write(scope.Webhooks)):
		return delivery.ResendTarget{}, delivery.ErrResendNotAuthorized
	}
	// The binding driver receives no identity claims, raw principal token or
	// arbitrary request headers. Its authority comes from installation config.
	target, err := r.Targets.ResolveOwnedResendTarget(targetContext{ctx}, req.Organization, req.Endpoint, req.Message)
	switch {
	case ctx.Err() != nil:
		return delivery.ResendTarget{}, delivery.ErrResendUnavailable
	case errors.Is(err, delivery.ErrResendNotAuthorized):
		return delivery.ResendTarget{}, delivery.ErrResendNotAuthorized
	case err != nil:
		return delivery.ResendTarget{}, delivery.ErrResendUnavailable
	case target.Organization != req.Organization || target.Message != req.Message || !endpointID.MatchString(target.Endpoint):
		return delivery.ResendTarget{}, delivery.ErrResendUnavailable
	default:
		return target, nil
	}
}

type targetContext struct{ context.Context }

func (targetContext) Value(any) any { return nil }

func resendActor(ctx context.Context) (*principal.Principal, error) {
	p, ok := principal.FromContext(ctx)
	if !ok || p == nil {
		return nil, apierrors.Unauthorized(resendCode+"MissingPrincipal", "No authenticated caller in context")
	}
	subject := strings.TrimSpace(p.Provisioning.Subject)
	if p.Kind != principal.KindOrganization || p.OrganizationTokenID != uuid.Nil || strings.HasPrefix(subject, "system:") {
		return nil, apierrors.Forbidden(principal.ErrCodeWrongCredentialKind, principal.ErrMsgWrongCredentialKind)
	}
	externalOrg := strings.TrimSpace(p.Provisioning.ExternalOrganizationID)
	if subject == "" || externalOrg == "" || p.UserID == uuid.Nil || p.OrganizationID != externalid.DeriveOrganizationID(externalOrg) {
		return nil, apierrors.Unauthorized(resendCode+"MissingPrincipal", "Resolved caller identity is incomplete")
	}
	return p, nil
}
