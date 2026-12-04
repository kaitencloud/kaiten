package server

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	svix "github.com/svix/svix-webhooks/go"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/config"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/entitlementcheck"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/flagcheck"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/kaitenclient"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/seed"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/incomingwebhooks/clerk/platformhttp"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/platform/auth"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/cdc"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
)

func TestUnifiedServerRequiresWebhookCredential(t *testing.T) {
	authorization, err := auth.New("http://127.0.0.1:1/api")
	require.NoError(t, err)
	var cfg config.Config
	cfg.Svix.APIKey = "  "
	_, err = New(Dependencies{Auth: authorization, UnifiedCDC: true}, cfg)
	require.ErrorContains(t, err, "unified SaaS requires SVIX_API_KEY")
}

func TestSplitClerkCallbackUsesScopedPlatformClient(t *testing.T) {
	const externalOrg = "org_unified_fixture"
	const bearer = "synthetic-clerk-deletion-token"
	calls := make(chan string, 3)
	platform := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls <- r.Method + " " + r.URL.Path + " " + r.Header.Get("Authorization")
		w.WriteHeader(http.StatusNoContent)
	}))
	defer platform.Close()
	secret := "whsec_" + base64.StdEncoding.EncodeToString([]byte("synthetic-clerk-signing-key"))
	path := filepath.Join(t.TempDir(), "signing")
	require.NoError(t, os.WriteFile(path, []byte(secret), 0o600))
	authorization, err := auth.New(platform.URL)
	require.NoError(t, err)
	deletes, err := platformhttp.New(platform.URL, bearer)
	require.NoError(t, err)
	cfg := config.Config{Svix: config.Svix{ClerkWebhookSigningSecretPath: path}}
	app, err := New(Dependencies{Auth: authorization, ClerkDeletes: deletes}, cfg)
	require.NoError(t, err)
	t.Cleanup(func() { require.NoError(t, app.Stop(context.Background())) })
	payload := []byte(`{"type":"organization.deleted","data":{"id":"org_unified_fixture"}}`)
	verifier, err := svix.NewWebhook(secret)
	require.NoError(t, err)
	now := time.Now()
	sig, err := verifier.Sign("msg_fixture", now, payload)
	require.NoError(t, err)
	request := func(path, signature string) int {
		t.Helper()
		req := httptest.NewRequest(http.MethodPost, path, bytes.NewReader(payload))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("svix-id", "msg_fixture")
		req.Header.Set("svix-timestamp", strconv.FormatInt(now.Unix(), 10))
		req.Header.Set("svix-signature", signature)
		res, err := app.Router().Test(req)
		require.NoError(t, err)
		defer res.Body.Close()
		return res.StatusCode
	}
	const receipt = "/webhooks/clerk/event"
	const check = "/internal/ext-authz/svix/clerk-webhooks" + receipt
	require.Equal(t, http.StatusUnauthorized, request(check, ""))
	require.Equal(t, http.StatusOK, request(check, sig))
	require.Empty(t, calls)
	// Simulate the gateway forwarding the receipt after the ext_authz check.
	require.Equal(t, http.StatusOK, request(receipt, sig))
	require.Len(t, calls, 1)
	require.Equal(t, "DELETE /platform/organizations/"+externalid.DeriveOrganizationID(externalOrg).String()+" Bearer "+bearer, <-calls)
}

func TestRetainedServingProfiles(t *testing.T) {
	for _, profile := range []string{"kbk", "fleet"} {
		t.Run(profile, func(t *testing.T) {
			// Probe mounted middleware and discovery, without reaching the SaaS DB
			// or any provider. Business handlers have their own fixture tests.
			const core = "http://127.0.0.1:1/api"
			dir := t.TempDir()
			secret := filepath.Join(dir, "key")
			require.NoError(t, os.WriteFile(secret, []byte("fixture-only"), 0o600))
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
				deps.ClerkDeletes, err = platformhttp.New(cfg.Kaiten.PlatformAPIURL, "fixture-key")
				require.NoError(t, err)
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
			require.Equal(t, []map[string]string{{"pubsubname": "rabbitmq-pubsub", "topic": "kaiten.events", "route": "/dapr/webhook-delivery/events", "deadLetterTopic": cdc.DeadLetterTopic}}, subs)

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
