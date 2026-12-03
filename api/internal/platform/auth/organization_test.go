package auth

import (
	"context"
	"errors"
	"testing"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/identity/validatetoken"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
)

type localValidate func(context.Context, string) (*validatetoken.ValidationResponse, error)

func (f localValidate) ValidateToken(ctx context.Context, value string) (*validatetoken.ValidationResponse, error) {
	return f(ctx, value)
}

type localProvision func(context.Context, *principal.Principal) error

func (f localProvision) Check(ctx context.Context, p *principal.Principal) error { return f(ctx, p) }

type localUserGrants func(context.Context, uuid.UUID, uuid.UUID) ([]string, error)

func (f localUserGrants) Resolve(ctx context.Context, org, user uuid.UUID) ([]string, error) {
	return f(ctx, org, user)
}

type localTokenGrants func(context.Context, uuid.UUID, string, string) (uuid.UUID, uuid.UUID, []string, error)

func (f localTokenGrants) Resolve(ctx context.Context, token uuid.UUID, subject, org string) (uuid.UUID, uuid.UUID, []string, error) {
	return f(ctx, token, subject, org)
}

func TestOrganizationCredentialsUsesStoredGrantsAndRechecksRevocation(t *testing.T) {
	t.Parallel()
	org := externalid.DeriveOrganizationID("org_fixture")
	human, machine, tokenID := uuid.New(), uuid.New(), uuid.New()
	subject := "external_subject"
	signed := func(method jwt.SigningMethod, key any, tokenID uuid.UUID) string {
		claims := jwt.MapClaims{"sub": subject, "kaiten_external_org_id": "org_fixture", "scopes": []string{"*"}}
		if tokenID != uuid.Nil {
			claims["kaiten_token_id"] = tokenID.String()
		}
		value, err := jwt.NewWithClaims(method, claims).SignedString(key)
		require.NoError(t, err)
		return value
	}
	provider := signed(jwt.SigningMethodHS256, []byte("synthetic-provider-key"), uuid.Nil)
	internal := signed(jwt.SigningMethodNone, jwt.UnsafeAllowNoneSignatureType, tokenID)
	revoked := false
	resolver := NewOrganizationCredentials(func(_ context.Context, value string) error {
		if value != provider {
			return errors.New("not a verified provider credential")
		}
		return nil
	}, localValidate(func(_ context.Context, raw string) (*validatetoken.ValidationResponse, error) {
		return &validatetoken.ValidationResponse{Valid: raw == "ksh_fixture", JWTToken: internal}, nil
	}), localProvision(func(_ context.Context, p *principal.Principal) error {
		require.Equal(t, uuid.Nil, p.OrganizationTokenID)
		require.Equal(t, "org_fixture", p.Provisioning.ExternalOrganizationID)
		p.UserID, p.OrganizationID = human, org
		return nil
	}), localUserGrants(func(_ context.Context, gotOrg, gotUser uuid.UUID) ([]string, error) {
		require.Equal(t, org, gotOrg)
		require.Equal(t, human, gotUser)
		return []string{"read:instances"}, nil
	}), localTokenGrants(func(_ context.Context, gotToken uuid.UUID, gotSubject, externalOrg string) (uuid.UUID, uuid.UUID, []string, error) {
		require.Equal(t, tokenID, gotToken)
		require.Equal(t, subject, gotSubject)
		require.Equal(t, "org_fixture", externalOrg)
		if revoked {
			return uuid.Nil, uuid.Nil, nil, apierrors.Forbidden("Auth.Revoked", "synthetic revocation")
		}
		return machine, org, []string{"read:customers"}, nil
	}))
	for _, tc := range []struct {
		credential string
		actor      uuid.UUID
		scope      string
	}{
		{provider, human, "read:instances"}, {"ksh_fixture", machine, "read:customers"},
	} {
		ctx, err := resolver.Resolve(t.Context(), tc.credential)
		require.NoError(t, err)
		cl, err := caller.Organization(ctx)
		require.NoError(t, err)
		require.Equal(t, tc.actor, cl.UserID())
		require.Equal(t, org, cl.OrganizationID())
		require.NoError(t, cl.Require(tc.scope))
		require.Error(t, cl.Require("write:instances"))
	}
	for _, raw := range []string{internal, "ksm_fixture", "ksh_invalid", ""} {
		_, err := resolver.Resolve(t.Context(), raw)
		require.Equal(t, 401, apierrors.GetHTTPStatus(err))
	}
	revoked = true
	_, err := resolver.Resolve(t.Context(), "ksh_fixture")
	require.Equal(t, 403, apierrors.GetHTTPStatus(err))
}
