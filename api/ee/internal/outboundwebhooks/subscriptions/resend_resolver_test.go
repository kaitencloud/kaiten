package subscriptions

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/outboundwebhooks/delivery"
	"github.com/kaitencloud/kaiten/api/internal/modules/users/resolveauthorization"
	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
)

type resendGrants func(context.Context, uuid.UUID, uuid.UUID) ([]string, error)

func (f resendGrants) ResolveGrants(ctx context.Context, org, user uuid.UUID) ([]string, error) {
	return f(ctx, org, user)
}

type ownedTargetFunc func(context.Context, uuid.UUID, string, string) (delivery.ResendTarget, error)

func (f ownedTargetFunc) ResolveOwnedResendTarget(ctx context.Context, org uuid.UUID, ep, msg string) (delivery.ResendTarget, error) {
	return f(ctx, org, ep, msg)
}

func TestResendResolverRefreshesHumanScopesAndRejectsTargetDrift(t *testing.T) {
	p := &principal.Principal{
		Kind: principal.KindOrganization, Token: "synthetic original bearer",
		UserID: uuid.New(), OrganizationID: externalid.DeriveOrganizationID("org_fixture"),
		Provisioning: principal.Provisioning{Subject: "user_fixture", ExternalOrganizationID: "org_fixture"},
		Scopes:       []string{scope.WriteAll()}, // Cached from ingress; must not decide the next check.
	}
	ctx, cancel := context.WithTimeout(principal.ContextWithPrincipal(t.Context(), p), time.Second)
	defer cancel()
	req := delivery.ResendRequest{Organization: p.OrganizationID, Actor: p.UserID, RequestID: uuid.New(),
		Endpoint: "owned:alias", Message: "msg_fixture"}
	want := delivery.ResendTarget{Organization: p.OrganizationID, Endpoint: "ep_canonical", Message: req.Message}
	grants, targets := 0, 0
	var scopeErr error
	allowed := []string{scope.Write(scope.Webhooks)}
	candidate := want
	r := CurrentResendResolver{
		Users: resolveauthorization.NewUseCase(resendGrants(func(_ context.Context, org, user uuid.UUID) ([]string, error) {
			grants++
			require.Equal(t, p.OrganizationID, org)
			require.Equal(t, p.UserID, user)
			return allowed, scopeErr
		})),
		Targets: ownedTargetFunc(func(ctx context.Context, org uuid.UUID, ep, msg string) (delivery.ResendTarget, error) {
			targets++
			_, gotPrincipal := principal.FromContext(ctx)
			require.False(t, gotPrincipal)
			_, bounded := ctx.Deadline()
			require.True(t, bounded)
			require.Equal(t, p.OrganizationID, org)
			require.Equal(t, req.Endpoint, ep)
			require.Equal(t, req.Message, msg)
			return candidate, nil
		}),
	}
	got, err := r.AuthorizeResend(ctx, req)
	require.NoError(t, err)
	require.Equal(t, want, got)
	allowed = []string{scope.Read(scope.Webhooks)}
	_, err = r.AuthorizeResend(ctx, req)
	require.ErrorIs(t, err, delivery.ErrResendNotAuthorized)
	require.Equal(t, 2, grants)
	require.Equal(t, 1, targets)
	scopeErr = pgx.ErrNoRows
	_, err = r.AuthorizeResend(ctx, req)
	require.ErrorIs(t, err, delivery.ErrResendNotAuthorized)
	scopeErr = errors.New("private query detail")
	_, err = r.AuthorizeResend(ctx, req)
	require.Equal(t, delivery.ErrResendUnavailable, err)
	require.Equal(t, 1, targets)

	allowed, scopeErr = []string{scope.Write(scope.Webhooks)}, nil
	candidate.Organization = uuid.New()
	_, err = r.AuthorizeResend(ctx, req)
	require.ErrorIs(t, err, delivery.ErrResendUnavailable)
	candidate = want
	candidate.Message = "msg_replacement"
	_, err = r.AuthorizeResend(ctx, req)
	require.ErrorIs(t, err, delivery.ErrResendUnavailable)
	require.Equal(t, 3, targets)

	for _, unauthorized := range []delivery.ResendRequest{
		{Organization: p.OrganizationID, Actor: uuid.New(), Endpoint: req.Endpoint, Message: req.Message},
		{Organization: uuid.New(), Actor: p.UserID, Endpoint: req.Endpoint, Message: req.Message},
		{Organization: p.OrganizationID, Actor: p.UserID, Endpoint: req.Endpoint, Message: "msg_bad%2Fsegment"},
	} {
		_, err = r.AuthorizeResend(ctx, unauthorized)
		require.ErrorIs(t, err, delivery.ErrResendNotAuthorized)
	}
	require.Equal(t, 6, grants)
	require.Equal(t, 3, targets)
}
