// Package auth turns the internal JWT a request arrives with into a
// principal.Principal.
//
// There are two middlewares here and they are deliberately not one. JWTMiddleware
// authenticates the Core API and understands ORGANIZATION credentials only;
// PlatformMiddleware (platform.go) authenticates the Platform API and understands
// PLATFORM credentials only. Each is installed on its own Fiber app, listening on
// its own port -- see internal/infrastructure/http/server.
//
// The split is the boundary. A single middleware had to read a claim off an
// unverified parse to decide which verification path to run, which meant the
// public listener's authentication pipeline contained the code that mints platform
// principals: one mistake in that branch away from a platform credential working
// on a tenant route. Now the Core pipeline has no platform branch and no signing
// key to verify one with, so the question "could a platform token authenticate
// here?" is answered by the type, not by a code path.
package auth

import (
	"strings"

	"github.com/gofiber/fiber/v3"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

type Middleware interface {
	Authorization() fiber.Handler
}

// JWTMiddleware extracts identity from a JWT already validated by the required
// reverse proxy. The API must not be exposed directly.
//
// It authenticates the CORE API and nothing else. It holds no platform signing
// key, reads no credential-kind claim, and has no path that can produce a
// principal of kind platform.
type JWTMiddleware struct {
	orgIDIssuer   string
	orgIDAudience string
}

// New builds the Core API's authentication middleware with the legacy claims
// contract. Core holds no signing keys; its required reverse proxy verifies JWTs.
func New() *JWTMiddleware {
	return &JWTMiddleware{}
}

// NewWithOrgIDFallback also accepts org_id from the configured issuer on JWTs
// issued solely for the Core API audience. Either setting empty disables it.
func NewWithOrgIDFallback(issuer, audience string) *JWTMiddleware {
	return &JWTMiddleware{orgIDIssuer: issuer, orgIDAudience: audience}
}

func (j *JWTMiddleware) Authorization() fiber.Handler {
	return func(ctx fiber.Ctx) error {
		tokenString, err := extractBearerToken(ctx)
		if err != nil {
			return err
		}

		claims, err := j.parseJWTClaims(tokenString)
		if err != nil {
			return err
		}

		i, err := organizationIdentityFromClaims(claims, tokenString)
		if err != nil {
			return err
		}

		defaultCtx := principal.ContextWithPrincipal(ctx.Context(), i)
		ctx.SetContext(defaultCtx)
		return ctx.Next()
	}
}

func extractBearerToken(ctx fiber.Ctx) (string, error) {
	authHeader := ctx.Get("Authorization")
	if authHeader == "" {
		return "", kaitenerrors.Unauthorized("Auth.MissingAuthorizationHeader", "Missing Authorization header")
	}

	const bearerPrefix = "Bearer "
	if len(authHeader) < len(bearerPrefix) || authHeader[:len(bearerPrefix)] != bearerPrefix {
		return "", kaitenerrors.Unauthorized("Auth.UnknownAuthorizationHeader", "Invalid Authorization header format")
	}

	return authHeader[len(bearerPrefix):], nil
}

func (j *JWTMiddleware) parseJWTClaims(tokenString string) (jwt.MapClaims, error) {
	token, _, err := jwt.NewParser().ParseUnverified(tokenString, jwt.MapClaims{})
	if err != nil {
		return nil, kaitenerrors.Unauthorized("Auth.InvalidToken", "Failed to parse JWT")
	}

	claims, ok := token.Claims.(jwt.MapClaims)
	if !ok {
		return nil, kaitenerrors.Unauthorized("Auth.InvalidClaims", "Invalid JWT claims")
	}

	if _, present := claims["kaiten_token_id"]; present && token.Method.Alg() != "none" {
		return nil, kaitenerrors.Unauthorized("Auth.InvalidToken", "Provider JWTs cannot identify an internal token")
	}
	if _, present := claims["kaiten_external_org_id"]; !present {
		if orgID := claimString(claims, "org_id"); strings.TrimSpace(orgID) != "" && j.canUseOrgID(token, claims) {
			claims["kaiten_external_org_id"] = orgID
		}
	}
	return claims, nil
}

func (j *JWTMiddleware) canUseOrgID(token *jwt.Token, claims jwt.MapClaims) bool {
	if j.orgIDIssuer == "" || j.orgIDAudience == "" || token.Method.Alg() == "none" {
		return false
	}
	// Require a single Core audience, not a token for another resource or a
	// multi-audience token. The reverse proxy remains responsible for signature
	// verification; this check does not turn ParseUnverified into verification.
	audiences, err := claims.GetAudience()
	if err != nil || len(audiences) != 1 || audiences[0] != j.orgIDAudience {
		return false
	}
	return jwt.NewValidator(jwt.WithIssuer(j.orgIDIssuer), jwt.WithExpirationRequired()).Validate(claims) == nil
}

// organizationIdentityFromClaims turns a set of claims into an organization
// principal, which is the only kind this middleware can produce.
//
// It reads no credential-kind claim. The Core pipeline never routes anything
// toward platform verification.
func organizationIdentityFromClaims(claims jwt.MapClaims, tokenString string) (*principal.Principal, error) {
	subject, subjectOk := claims["sub"].(string)
	externalOrgID, orgOk := claims["kaiten_external_org_id"].(string)

	if !subjectOk || subject == "" {
		return nil, kaitenerrors.Unauthorized("Auth.MissingClaims", "Missing required JWT claims (sub)")
	}
	if !orgOk || externalOrgID == "" {
		return nil, kaitenerrors.Unauthorized("Auth.MissingClaims", "Missing required JWT claims (kaiten_external_org_id)")
	}

	var tokenID uuid.UUID
	if value, present := claims["kaiten_token_id"]; present {
		raw, ok := value.(string)
		var err error
		tokenID, err = uuid.Parse(raw)
		if !ok || err != nil || tokenID == uuid.Nil {
			return nil, kaitenerrors.Unauthorized("Auth.InvalidToken", "Invalid internal credential identity")
		}
	}
	return &principal.Principal{
		OrganizationTokenID: tokenID,
		Token:               tokenString,
		Kind:                principal.KindOrganization,
		Provisioning: principal.Provisioning{
			Subject:                subject,
			Email:                  claimString(claims, "email"),
			Name:                   claimString(claims, "name"),
			OrganizationName:       claimString(claims, "kaiten_org_name"),
			ExternalOrganizationID: externalOrgID,
		},
	}, nil
}

func claimString(claims jwt.MapClaims, key string) string {
	value, _ := claims[key].(string)
	return value
}
