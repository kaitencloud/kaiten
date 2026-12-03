package beta

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/instances/betamembership"
	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/kaitencloud/kaiten/api/pkg/fiberapi"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
)

type userFunc func(context.Context, uuid.UUID, uuid.UUID) ([]string, error)

func (f userFunc) Resolve(ctx context.Context, org, actor uuid.UUID) ([]string, error) {
	return f(ctx, org, actor)
}

type writerFunc func(context.Context, uuid.UUID, uuid.UUID, string, bool) error

func (f writerFunc) SetBeta(ctx context.Context, org, actor uuid.UUID, slug string, enabled bool) error {
	return f(ctx, org, actor, slug, enabled)
}

func TestBetaUsesCurrentHumanAdminAndBoundOrganization(t *testing.T) {
	externalOrg := "org_example"
	org := externalid.DeriveOrganizationID(externalOrg)
	for _, tc := range []struct {
		name                                string
		actor                               func(*principal.Principal)
		body                                string
		writerError                         error
		unwired, demoted, cancelsAfterWrite bool
		want                                int
		called                              bool
		wire                                string
	}{
		{name: "opt out", want: 200, called: true, wire: `"enabled":false`},
		{name: "insufficient current grants", actor: func(p *principal.Principal) { p.Scopes = []string{scope.Write(scope.BetaFeatures)} }, want: 403, wire: "AdminRequired"},
		{name: "machine admin", actor: func(p *principal.Principal) { p.OrganizationTokenID = uuid.New() }, want: 403, wire: principal.ErrCodeWrongCredentialKind},
		{name: "nonhuman subject", actor: func(p *principal.Principal) { p.Provisioning.Subject = "system:fixture" }, want: 403},
		{name: "revoked current administrator", demoted: true, want: 403, wire: "AdminRequired"},
		{name: "late success is not returned", cancelsAfterWrite: true, want: 503, called: true, wire: "Unavailable"},
		{name: "Platform", actor: func(p *principal.Principal) { p.Kind = principal.KindPlatform }, want: 403},
		{name: "no human subject", actor: func(p *principal.Principal) { p.Provisioning.Subject = "" }, want: 401},
		{name: "other tenant", actor: func(p *principal.Principal) { p.OrganizationID = uuid.New() }, want: 401},
		{name: "missing enabled", body: `{"organizationId":"other"}`, want: 400, wire: "InvalidBody"},
		{name: "null enabled", body: `{"enabled":null}`, want: 400, wire: "InvalidBody"},
		{name: "administrator revoked inside writer", writerError: betamembership.ErrAdminRequired, want: 403, called: true, wire: "AdminRequired"},
		{name: "stage changed or private", writerError: betamembership.ErrNotToggleable, want: 403, called: true, wire: "NotToggleable"},
		{name: "target not provisioned", writerError: betamembership.ErrNotProvisioned, want: 404, called: true, wire: "NotProvisioned"},
		{name: "setting conflict", writerError: betamembership.ErrNotAccepted, want: 409, called: true, wire: "NotAccepted"},
		{name: "lost reply", writerError: errors.New("synthetic internal control-plane error"), want: 503, called: true, wire: "Unavailable"},
		{name: "missing writer", unwired: true, want: 503, wire: "Unavailable"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
			p := &principal.Principal{Kind: principal.KindOrganization, UserID: uuid.New(), OrganizationID: org,
				Token: "synthetic bearer", Scopes: []string{scope.WriteAll()}, Provisioning: principal.Provisioning{Subject: "human_fixture", ExternalOrganizationID: externalOrg}}
			if tc.actor != nil {
				tc.actor(p)
			}
			requestCtx, cancel := context.WithCancel(t.Context())
			defer cancel()
			group := app.Group("/api", func(c fiber.Ctx) error {
				c.SetContext(principal.ContextWithPrincipal(requestCtx, p))
				return c.Next()
			})
			calls := 0
			var writer Writer = writerFunc(func(ctx context.Context, gotOrg, actor uuid.UUID, slug string, enabled bool) error {
				calls++
				require.Equal(t, org, gotOrg)
				require.Equal(t, p.UserID, actor)
				require.Equal(t, "example-beta", slug)
				require.False(t, enabled)
				_, hasDeadline := ctx.Deadline()
				require.True(t, hasDeadline)
				_, hasPrincipal := principal.FromContext(ctx)
				require.False(t, hasPrincipal)
				if tc.cancelsAfterWrite {
					cancel()
				}
				return tc.writerError
			})
			if tc.unwired {
				writer = nil
			}
			Register(group, userFunc(func(_ context.Context, gotOrg, actor uuid.UUID) ([]string, error) {
				require.Equal(t, org, gotOrg)
				require.Equal(t, p.UserID, actor)
				if tc.demoted {
					return []string{scope.Write(scope.BetaFeatures)}, nil
				}
				return []string{scope.WriteAll()}, nil
			}), writer)
			body := tc.body
			if body == "" {
				body = `{"enabled":false,"organizationId":"other","instanceSlug":"other"}`
			}
			request := httptest.NewRequest(http.MethodPut, "/api/beta-features/example-beta?organization=other", strings.NewReader(body))
			request.Header.Set(fiber.HeaderContentType, fiber.MIMEApplicationJSON)
			response, err := app.Test(request)
			require.NoError(t, err)
			defer response.Body.Close()
			wire, err := io.ReadAll(response.Body)
			require.NoError(t, err)
			require.Equal(t, tc.want, response.StatusCode, string(wire))
			require.Contains(t, string(wire), tc.wire)
			require.NotContains(t, string(wire), "synthetic internal")
			require.Equal(t, tc.called, calls == 1)
		})
	}
}
