package auth

import (
	"context"
	"strings"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/modules/identity/validatetoken"
	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/internal/shared/token"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// ProviderJWTVerifier verifies the signed token against the deployment's own identity provider.
// Unlike the Core HTTP parser, the direct path cannot assume the request came through Envoy.
type ProviderJWTVerifier func(context.Context, string) error

type organizationProvisioner interface {
	Check(context.Context, *principal.Principal) error
}

// OrganizationCredentials resolves raw tenant credentials for an in-process caller.
// It reuses Core's JIT and authorization stores, without trusting proxy headers or
// accepting an unsigned JWT from the caller.
type OrganizationCredentials struct {
	verify    ProviderJWTVerifier
	validate  validatetoken.UseCase
	provision organizationProvisioner
	users     UserAuthorizationResolver
	tokens    TokenAuthorizationResolver
}

func NewOrganizationCredentials(verify ProviderJWTVerifier, validate validatetoken.UseCase, provision organizationProvisioner, users UserAuthorizationResolver, tokens TokenAuthorizationResolver) *OrganizationCredentials {
	return &OrganizationCredentials{verify: verify, validate: validate, provision: provision, users: users, tokens: tokens}
}

func (r *OrganizationCredentials) Resolve(ctx context.Context, credential string) (context.Context, error) {
	rejected := func() (context.Context, error) {
		return nil, apierrors.Unauthorized("Auth.InvalidToken", "Core rejected the caller credential")
	}
	machine := strings.HasPrefix(credential, token.PrefixOrganization)
	jwt := credential
	if machine {
		validated, err := r.validate.ValidateToken(ctx, credential)
		if err != nil {
			return nil, err
		}
		if validated == nil || !validated.Valid || validated.JWTToken == "" {
			return rejected()
		}
		jwt = validated.JWTToken // Only the Core validator may supply an internal JWT.
	} else if r.verify == nil || r.verify(ctx, jwt) != nil {
		return rejected()
	}
	claims, err := parseJWTClaims(jwt)
	if err != nil {
		return rejected()
	}
	p, err := organizationIdentityFromClaims(claims, credential)
	if err != nil || machine != (p.OrganizationTokenID != uuid.Nil) {
		return rejected()
	}
	if !machine {
		if err := r.provision.Check(ctx, p); err != nil {
			return nil, err
		}
	}
	if err := resolveOrganizationGrants(ctx, p, r.users, r.tokens); err != nil {
		return nil, err
	}
	return principal.ContextWithPrincipal(ctx, p), nil
}
