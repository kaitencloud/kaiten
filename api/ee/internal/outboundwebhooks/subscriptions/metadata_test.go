package subscriptions

import (
	"context"
	"errors"
	"io"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/fiberapi"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
)

type reader struct {
	t   *testing.T
	org uuid.UUID

	grantCalls, providerCalls int
	grant                     bool
	grantErr, metadataErr     error
	secret                    string
}

func (r *reader) WebhooksGranted(ctx context.Context, org uuid.UUID) (bool, error) {
	r.grantCalls++
	require.Equal(r.t, r.org, org)
	_, bounded := ctx.Deadline()
	require.True(r.t, bounded)
	return r.grant, r.grantErr
}

var stamp = time.Date(2026, 12, 1, 11, 30, 0, 123000000, time.FixedZone("fixture", -3600))

func (r *reader) ListEndpoints(_ context.Context, org uuid.UUID) ([]Endpoint, error) {
	r.providerCalls++
	require.Equal(r.t, r.org, org)
	return []Endpoint{{ID: "ep_fixture", URL: "https://example.invalid", CreatedAt: stamp, UpdatedAt: stamp}}, r.metadataErr
}

func (r *reader) GetEndpointWithSecret(_ context.Context, org uuid.UUID, endpoint string) (Endpoint, string, error) {
	r.providerCalls++
	require.Equal(r.t, r.org, org)
	require.Equal(r.t, "owned-uid", endpoint)
	return Endpoint{ID: "ep_fixture", URL: "https://example.invalid", CreatedAt: stamp, UpdatedAt: stamp}, r.secret, r.metadataErr
}

func TestMetadataCompatibilityDoesNotSelectAnotherApplicationOrLeakProviderErrors(t *testing.T) {
	for _, tc := range []struct {
		name, detail, wire    string
		kind                  principal.Kind
		noScope, denied       bool
		grantErr, readErr     error
		missingSecret         bool
		status, grant, source int
	}{
		{name: "list omits secret and keeps UTC", status: 200, grant: 1, source: 1, wire: `"createdAt":"2026-12-01T12:30:00.123Z"`},
		{name: "list returns empty on explicit missing app", status: 200, grant: 1, source: 1, readErr: ErrNotFound, wire: `[]`},
		{name: "detail retains scoped signing secret", detail: "/owned-uid", status: 200, grant: 1, source: 1, wire: `"signingSecret":"synthetic-signing-secret"`},
		{name: "detail missing", detail: "/owned-uid", status: 404, grant: 1, source: 1, readErr: ErrNotFound, wire: "Svix.NotFound"},
		{name: "no missing secret success", detail: "/owned-uid", status: 500, grant: 1, source: 1, missingSecret: true},
		{name: "invalid endpoint", detail: "/bad%25id", status: 400, grant: 1, wire: "InvalidWebhookID"},
		{name: "provider error text is not a 404", status: 500, grant: 1, source: 1, readErr: errors.New("private provider URL contains 404"), wire: "Svix.CommunicationFailure"},
		{name: "compatibility grant denied", denied: true, status: 403, grant: 1, wire: "Webhooks.NotEntitled"},
		{name: "compatibility grant unavailable", grantErr: errors.New("private failure"), status: 503, grant: 1, wire: "Webhooks.EntitlementVerificationUnavailable"},
		{name: "no scope means no vendor read", noScope: true, status: 403},
		{name: "wrong credential class", kind: principal.KindPlatform, status: 403},
	} {
		t.Run(tc.name, func(t *testing.T) {
			app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
			org := uuid.New()
			group := app.Group("/api", func(c fiber.Ctx) error {
				p := &principal.Principal{Kind: principal.KindOrganization, OrganizationID: org, UserID: uuid.New(), Scopes: []string{scope.Read(scope.Webhooks)}}
				if tc.kind != "" {
					p.Kind = tc.kind
				}
				if tc.noScope {
					p.Scopes = nil
				}
				c.SetContext(principal.ContextWithPrincipal(c.Context(), p))
				return c.Next()
			})
			r := &reader{t: t, org: org, grant: !tc.denied, grantErr: tc.grantErr, metadataErr: tc.readErr}
			if !tc.missingSecret {
				r.secret = "synthetic-signing-secret"
			}
			RegisterMetadata(group, r, r)
			req := httptest.NewRequest("GET", "/api/webhooks"+tc.detail+"?organization="+uuid.NewString(), nil)
			resp, err := app.Test(req)
			require.NoError(t, err)
			defer resp.Body.Close()
			wire, err := io.ReadAll(resp.Body)
			require.NoError(t, err)
			require.Equal(t, tc.status, resp.StatusCode, string(wire))
			require.Contains(t, string(wire), tc.wire)
			require.NotContains(t, string(wire), "private")
			if tc.detail == "" || tc.status != 200 {
				require.NotContains(t, string(wire), "signingSecret")
			}
			require.Equal(t, "no-store", resp.Header.Get("Cache-Control"))
			require.Equal(t, tc.grant, r.grantCalls)
			require.Equal(t, tc.source, r.providerCalls)
		})
	}
}
