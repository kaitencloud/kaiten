package cloud

import (
	"context"
	"net/http"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/platform/principal"
	"github.com/kaitencloud/kaiten/api/internal/modules/identity/getauthorization"
	"github.com/kaitencloud/kaiten/api/internal/platform/auth"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	coreprincipal "github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// Bound once during Core construction, before either HTTP listener serves.
type organizationPort struct {
	credentials *auth.OrganizationCredentials
}

func (p *organizationPort) saasAuthorization(ctx context.Context, bearer string) (*principal.Principal, error) {
	_, grants, email, err := resolvePerson(ctx, p.credentials, bearer)
	if err != nil {
		switch apierrors.GetHTTPStatus(err) {
		case http.StatusUnauthorized:
			return nil, apierrors.Unauthorized("Auth.InvalidToken", "Core rejected the caller credential")
		case http.StatusForbidden:
			return nil, apierrors.Forbidden("Auth.AuthorizationDenied", "Core rejected the caller authorization")
		default:
			return nil, apierrors.Unavailable("Auth.AuthorizationUnavailable", "Current Core authorization could not be resolved")
		}
	}
	return &principal.Principal{
		Token: bearer, Subject: grants.Subject,
		ExternalOrganizationID: grants.ExternalOrganizationID, Scopes: grants.Scopes, Email: email,
	}, nil
}

func (p *organizationPort) caller(ctx context.Context, bearer string) (caller.OrganizationCaller, error) {
	cl, _, err := resolveOrganization(ctx, p.credentials, bearer)
	return cl, err
}

func resolveOrganization(ctx context.Context, credentials *auth.OrganizationCredentials, bearer string) (caller.OrganizationCaller, getauthorization.Authorization, error) {
	cl, grants, _, err := resolvePerson(ctx, credentials, bearer)
	return cl, grants, err
}

// resolvePerson also answers the e-mail of the person the credential is for, as
// the identity provider signed it, and "" for a machine's.
func resolvePerson(ctx context.Context, credentials *auth.OrganizationCredentials, bearer string) (cl caller.OrganizationCaller, grants getauthorization.Authorization, email string, err error) {
	if credentials == nil {
		return cl, grants, "", apierrors.Unavailable("Auth.AuthorizationUnavailable", "Current Core authorization could not be resolved")
	}
	ctx, err = credentials.Resolve(ctx, bearer)
	if err != nil {
		return cl, grants, "", err
	}
	if cl, err = caller.Organization(ctx); err != nil {
		return cl, grants, "", err
	}
	if p, ok := coreprincipal.FromContext(ctx); ok && p.OrganizationTokenID == uuid.Nil {
		email = p.Provisioning.Email
	}
	grants, err = getauthorization.Current(ctx, cl)
	return cl, grants, email, err
}
