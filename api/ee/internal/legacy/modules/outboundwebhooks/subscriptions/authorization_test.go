package subscriptions

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	fiberapi "github.com/kaitencloud/kaiten/api/pkg/fiberapi"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	svix "github.com/svix/svix-webhooks/go"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/auth"
)

// Real SaaS middleware, all subscription routes and the Svix SDK run against
// synthetic HTTP services. Core's answer changes; the caller token never does.
func TestWebhookAuthorizationTracksCurrentCoreGrants(t *testing.T) {
	t.Parallel()
	for _, machine := range []bool{false, true} {
		t.Run(map[bool]string{false: "human", true: "machine"}[machine], func(t *testing.T) {
			claims := jwt.MapClaims{"sub": "user_test", "kaiten_external_org_id": "org_untrusted", "scopes": []string{"write:*"}}
			if machine {
				claims["kaiten_token_id"] = uuid.NewString()
			}
			token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte("synthetic-only"))
			require.NoError(t, err)
			var scopes atomic.Value
			scopes.Store([]string{})
			var coreStatus atomic.Int32
			coreStatus.Store(200)
			var resolutions, effects atomic.Int32
			core := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				resolutions.Add(1)
				assert.Equal(t, "Bearer "+token, r.Header.Get("Authorization"))
				w.WriteHeader(int(coreStatus.Load()))
				_ = json.NewEncoder(w).Encode(map[string]any{
					"kind": "organization", "userId": uuid.NewString(), "organizationId": externalid.DeriveOrganizationID("org_core"),
					"externalOrganizationId": "org_core", "subject": "user_core", "scopes": scopes.Load(),
				})
			}))
			svixServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				effects.Add(1)
				assert.Contains(t, r.URL.Path, externalid.DeriveOrganizationID("org_core").String())
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(201)
				_, _ = w.Write([]byte(`{"id":"ep_test","url":"https://example.invalid/webhook","filterTypes":["com.kaiten.customer.v1.created"],"createdAt":"2026-10-22T00:00:00Z","updatedAt":"2026-10-22T00:00:00Z"}`))
			}))
			defer svixServer.Close()
			serverURL, err := url.Parse(svixServer.URL)
			require.NoError(t, err)
			client, err := svix.New("testsk", &svix.SvixOptions{ServerUrl: serverURL})
			require.NoError(t, err)
			middleware, err := auth.New(core.URL)
			require.NoError(t, err)
			app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
			api := app.Group("/api")
			api.Use(middleware.Authorization())
			NewUseCases(client, &licence{entitled: true}).RegisterAPI(api)
			request := func(method, path string) int {
				req := httptest.NewRequest(method, path, strings.NewReader(`{"url":"https://example.invalid/webhook","eventTypes":["com.kaiten.customer.v1.created"]}`))
				req.Header.Set("Authorization", "Bearer "+token)
				req.Header.Set("Content-Type", "application/json")
				resp, err := app.Test(req)
				require.NoError(t, err)
				_ = resp.Body.Close()
				return resp.StatusCode
			}
			assert.Equal(t, 403, request(http.MethodPost, "/api/webhooks"), "JWT wildcard must grant nothing")
			assert.Zero(t, effects.Load())
			scopes.Store([]string{"write:webhooks"})
			assert.Equal(t, 201, request(http.MethodPost, "/api/webhooks"), "grant takes effect with unchanged token")
			assert.EqualValues(t, 1, effects.Load())
			scopes.Store([]string{"read:webhooks"})
			assert.Equal(t, 403, request(http.MethodPost, "/api/webhooks"), "read grant cannot write")
			scopes.Store([]string{})
			for _, route := range routes {
				assert.Equal(t, 403, request(route.method, route.path), "revocation: %s %s", route.method, route.path)
			}
			assert.EqualValues(t, 1, effects.Load(), "revocation must have no Svix side effect")
			scopes.Store([]string{"write:webhooks"})
			for _, status := range []int32{401, 403, 503} {
				coreStatus.Store(status)
				for _, route := range routes {
					assert.Equal(t, int(status), request(route.method, route.path))
				}
			}
			assert.EqualValues(t, 1, effects.Load())
			assert.Greater(t, resolutions.Load(), int32(1), "grants resolved for every request")
			core.Close()
			for _, route := range routes {
				assert.Equal(t, 503, request(route.method, route.path))
			}
			assert.EqualValues(t, 1, effects.Load(), "unreachable Core must have no Svix side effect")
		})
	}
}
