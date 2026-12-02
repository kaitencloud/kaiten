package server

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/config"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/entitlementcheck"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/flagcheck"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/kaitenclient"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/demo/seed"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/auth"
	"github.com/stretchr/testify/require"
)

func TestUnifiedServerRequiresWebhookCredential(t *testing.T) {
	authorization, err := auth.New("http://127.0.0.1:1/api")
	require.NoError(t, err)
	var cfg config.Config
	cfg.Svix.APIKey = "  "
	_, err = New(Dependencies{Auth: authorization, UnifiedCDC: true}, cfg)
	require.ErrorContains(t, err, "unified SaaS requires SVIX_API_KEY")
}

func TestRetainedServingProfiles(t *testing.T) {
	for _, profile := range []string{"kbk", "fleet"} {
		t.Run(profile, func(t *testing.T) {
			// Probe mounted middleware and discovery, without reaching the SaaS DB
			// or any provider. Business handlers have their own fixture tests.
			const core = "http://127.0.0.1:1/api"
			dir := t.TempDir()
			secret := filepath.Join(dir, "key")
			require.NoError(t, os.WriteFile(secret, []byte("fixture-only"), 0600))
			authorization, err := auth.New(core)
			require.NoError(t, err)
			quota, err := entitlementcheck.New(core, secret)
			require.NoError(t, err)
			flags, err := flagcheck.New(t.Context(), core, secret)
			require.NoError(t, err)
			deps := Dependencies{Auth: authorization, Flags: flags, WebhookQuota: quota, WebhookEntitlements: quota}
			var cfg config.Config
			cfg.Kaiten.APIURL = core
			cfg.Kaiten.DogfoodingTokenFile = secret
			cfg.Svix.APIKey = "fixture-key"
			cfg.PlanBilling.Enabled = true
			cfg.BetaFeatures.Enabled = true
			if profile == "kbk" {
				client, err := kaitenclient.New(core)
				require.NoError(t, err)
				deps.DemoCore = new(seed.NewSDKCore(client))
				cfg.Demo.Enabled = true
				cfg.Onboarding.Enabled = true
				cfg.Svix.OnboardingSigningSecretPath = secret
				cfg.Svix.ClerkWebhookSigningSecretPath = secret
				cfg.Svix.WebhooksSigningSecretPath = secret
				cfg.Kaiten.PlatformAPIURL = "http://127.0.0.1:1/platform"
				cfg.Kaiten.OnboardingKbKTokenFile = secret
				cfg.Clerk.ApplicationKeyDir = dir
				cfg.Svix.EnvironmentKeyDir = dir
				deps.ClerkDeleteToken = "fixture-key"
			}
			app, err := New(deps, cfg)
			require.NoError(t, err)
			t.Cleanup(func() { require.NoError(t, app.Stop(context.Background())) })
			check := func(method, path string, status int) {
				t.Helper()
				res, err := app.router.Test(httptest.NewRequest(method, path, nil))
				require.NoError(t, err)
				defer res.Body.Close()
				require.Equal(t, status, res.StatusCode, "%s %s", method, path)
			}
			check(http.MethodGet, "/healthz", http.StatusOK)
			check(http.MethodGet, "/api/webhooks", http.StatusUnauthorized)
			check(http.MethodPost, "/api/plan/session", http.StatusUnauthorized)
			check(http.MethodPut, "/api/beta-features/test-flag", http.StatusUnauthorized)
			res, err := app.router.Test(httptest.NewRequest(http.MethodGet, "/dapr/subscribe", nil))
			require.NoError(t, err)
			defer res.Body.Close()
			require.Equal(t, http.StatusOK, res.StatusCode)
			var subs []map[string]string
			require.NoError(t, json.NewDecoder(res.Body).Decode(&subs))
			require.Equal(t, []map[string]string{{"pubsubname": "rabbitmq-pubsub", "topic": "kaiten.events", "route": "/dapr/webhook-delivery/events"}}, subs)

			routes := map[string]bool{}
			for _, route := range app.router.GetRoutes(true) {
				routes[route.Method+" "+route.Path] = true
			}
			for _, route := range []string{"GET /api/webhooks", "POST /api/plan/session", "PUT /api/beta-features/:flagSlug", "POST /dapr/webhook-delivery/events"} {
				require.True(t, routes[route], route)
			}
			deps.UnifiedCDC = true
			unified, err := New(deps, cfg)
			require.NoError(t, err)
			t.Cleanup(func() { require.NoError(t, unified.Stop(context.Background())) })
			require.NotNil(t, unified.Consumer())
			require.Equal(t, "webhook-delivery", unified.Consumer().Name())
			res, err = unified.Router().Test(httptest.NewRequest(http.MethodGet, "/dapr/subscribe", nil))
			require.NoError(t, err)
			defer res.Body.Close()
			require.Equal(t, http.StatusNotFound, res.StatusCode)
			for route := range routes {
				if strings.Contains(route, " /dapr/") {
					delete(routes, route)
				}
			}
			unifiedRoutes := map[string]bool{}
			for _, route := range unified.Router().GetRoutes(true) {
				unifiedRoutes[route.Method+" "+route.Path] = true
			}
			require.Equal(t, routes, unifiedRoutes, "unified EE must keep its HTTP routes but expose no second Dapr transport")

			for _, route := range []string{"GET /api/demo/status", "POST /onboarding", "POST /webhooks/clerk/event", "POST /internal/ext-authz/svix/clerk-webhooks/*", "POST /internal/ext-authz/svix/webhooks/*"} {
				require.Equal(t, profile == "kbk", routes[route], route)
			}
		})
	}
}
