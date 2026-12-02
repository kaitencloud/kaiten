// Package auth resolves the caller and current grants through Core's public API.
// The caller's credential is forwarded unchanged through Core's Envoy trust
// boundary; JWT claims are never used as authorization grants here.
package auth

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
)

type Middleware interface {
	Authorization() fiber.Handler
}

type JWTMiddleware struct {
	endpoint string
	client   *http.Client
}

// New targets the Envoy-fronted Core API, not the control plane. No service
// credential or grant cache is used. Redirects must not forward caller secrets.
func New(apiURL string) (*JWTMiddleware, error) {
	u, err := url.Parse(apiURL)
	if err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return nil, fmt.Errorf("auth: a Core API URL without credentials, query or fragment is required")
	}
	u.Path = strings.TrimRight(u.Path, "/") + "/authorization"
	return &JWTMiddleware{
		endpoint: u.String(),
		client: &http.Client{
			Timeout:       5 * time.Second,
			CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse },
		},
	}, nil
}

func (j *JWTMiddleware) Authorization() fiber.Handler {
	return func(ctx fiber.Ctx) error {
		token, err := extractBearerToken(ctx)
		if err != nil {
			return err
		}
		p, err := j.resolve(ctx.Context(), token)
		if err != nil {
			return err
		}
		ctx.SetContext(principal.ContextWithPrincipal(ctx.Context(), p))
		return ctx.Next()
	}
}

func extractBearerToken(ctx fiber.Ctx) (string, error) {
	header := ctx.Get("Authorization")
	const prefix = "Bearer "
	if !strings.HasPrefix(header, prefix) || strings.TrimSpace(strings.TrimPrefix(header, prefix)) == "" {
		return "", kaitenerrors.Unauthorized("Auth.MissingAuthorizationHeader", "Missing or malformed Authorization header")
	}
	return strings.TrimPrefix(header, prefix), nil
}

// authorization is deliberately a credential-free DTO, not a Core principal.
// Unknown fields are ignored for forwards-compatible additive contract changes.
type authorization struct {
	Kind                   string    `json:"kind"`
	UserID                 uuid.UUID `json:"userId"`
	OrganizationID         uuid.UUID `json:"organizationId"`
	ExternalOrganizationID string    `json:"externalOrganizationId"`
	Subject                string    `json:"subject"`
	Scopes                 []string  `json:"scopes"`
}

func (j *JWTMiddleware) resolve(ctx context.Context, token string) (*principal.Principal, error) {
	unavailable := func() error {
		return kaitenerrors.Unavailable("Auth.AuthorizationUnavailable", "Current Core authorization could not be resolved")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, j.endpoint, nil)
	if err != nil {
		return nil, unavailable()
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Cache-Control", "no-store")
	resp, err := j.client.Do(req)
	if err != nil {
		return nil, unavailable()
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode == http.StatusUnauthorized {
		return nil, kaitenerrors.Unauthorized("Auth.InvalidToken", "Core rejected the caller credential")
	}
	if resp.StatusCode == http.StatusForbidden {
		return nil, kaitenerrors.Forbidden("Auth.AuthorizationDenied", "Core rejected the caller authorization")
	}
	if resp.StatusCode != http.StatusOK {
		return nil, unavailable()
	}
	const maxResponse = 64 * 1024
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxResponse+1))
	if err != nil || len(body) > maxResponse {
		return nil, unavailable()
	}
	var grants authorization
	if err := json.Unmarshal(body, &grants); err != nil || grants.Kind != "organization" || grants.UserID == uuid.Nil || grants.OrganizationID == uuid.Nil || grants.Subject == "" || grants.ExternalOrganizationID == "" || externalid.DeriveOrganizationID(grants.ExternalOrganizationID) != grants.OrganizationID || grants.Scopes == nil {
		return nil, unavailable()
	}
	return &principal.Principal{
		Token: token, Subject: grants.Subject,
		ExternalOrganizationID: grants.ExternalOrganizationID,
		Scopes:                 grants.Scopes,
	}, nil
}
