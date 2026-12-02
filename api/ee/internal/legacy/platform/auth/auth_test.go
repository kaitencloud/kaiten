package auth

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	fiberapi "github.com/kaitencloud/kaiten/api/pkg/fiberapi"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
)

func TestAuthorizationUsesCoreIdentityAndStoredGrants(t *testing.T) {
	t.Parallel()
	for _, token := range []string{"unchanged-human-jwt", "ksh_synthetic-machine-token"} {
		t.Run(token, func(t *testing.T) {
			core := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				assert.Equal(t, "/api/authorization", r.URL.Path)
				assert.Equal(t, "Bearer "+token, r.Header.Get("Authorization"))
				assert.Empty(t, r.Header.Get("Cookie"))
				_ = json.NewEncoder(w).Encode(authorization{
					Kind: "organization", UserID: uuid.New(), OrganizationID: externalid.DeriveOrganizationID("org_core"),
					ExternalOrganizationID: "org_core", Subject: "core_subject", Scopes: []string{"read:webhooks"},
				})
			}))
			defer core.Close()
			middleware, err := New(core.URL + "/api/")
			require.NoError(t, err)
			app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
			app.Use(middleware.Authorization())
			var reached *principal.Principal
			app.Get("/", func(c fiber.Ctx) error {
				reached, _ = principal.FromContext(c.Context())
				return c.SendStatus(http.StatusOK)
			})
			req := httptest.NewRequest(http.MethodGet, "/", nil)
			req.Header.Set("Authorization", "Bearer "+token)
			req.Header.Set("Cookie", "synthetic-cookie=not-forwarded")
			resp, err := app.Test(req)
			require.NoError(t, err)
			defer func() { _ = resp.Body.Close() }()
			require.Equal(t, http.StatusOK, resp.StatusCode)
			require.NotNil(t, reached)
			assert.Equal(t, token, reached.Token)
			assert.Equal(t, "org_core", reached.ExternalOrganizationID)
			assert.Equal(t, "core_subject", reached.Subject)
			assert.Equal(t, []string{"read:webhooks"}, reached.Scopes)
		})
	}
}

func TestAuthorizationFailsClosed(t *testing.T) {
	t.Parallel()
	valid := `{"kind":"organization","userId":"00000000-0000-0000-0000-000000000001","organizationId":"` + externalid.DeriveOrganizationID("org_core").String() + `","externalOrganizationId":"org_core","subject":"user_core","scopes":[]}`
	for _, tc := range []struct {
		name   string
		status int
		body   string
		want   int
	}{
		{"no grants is authenticated", 200, valid, 200},
		{"invalid credential", 401, "secret upstream body", 401},
		{"inactive member", 403, "secret upstream body", 403},
		{"Core unavailable", 503, "secret upstream body", 503},
		{"old Core endpoint missing", 404, "", 503},
		{"redirect", 302, "", 503},
		{"malformed", 200, "{", 503},
		{"missing grants", 200, strings.Replace(valid, `,"scopes":[]`, "", 1), 503},
		{"wrong kind", 200, strings.Replace(valid, "organization\"", "platform\"", 1), 503},
		{"org mismatch", 200, strings.Replace(valid, "org_core", "org_other", 1), 503},
		{"oversized", 200, strings.Repeat(" ", 65537), 503},
	} {
		t.Run(tc.name, func(t *testing.T) {
			core := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(tc.status)
				_, _ = w.Write([]byte(tc.body))
			}))
			defer core.Close()
			middleware, err := New(core.URL)
			require.NoError(t, err)
			app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
			app.Use(middleware.Authorization())
			reached := false
			app.Get("/", func(c fiber.Ctx) error { reached = true; return c.SendStatus(200) })
			req := httptest.NewRequest(http.MethodGet, "/", nil)
			req.Header.Set("Authorization", "Bearer synthetic-credential")
			resp, err := app.Test(req)
			require.NoError(t, err)
			defer func() { _ = resp.Body.Close() }()
			assert.Equal(t, tc.want, resp.StatusCode)
			assert.Equal(t, tc.want == 200, reached)
		})
	}
}

func TestAuthorizationRejectsMissingOrMalformedHeaderBeforeCore(t *testing.T) {
	t.Parallel()
	for _, header := range []string{"", "Bearer ", "Bearer    ", "Basic synthetic", "Bearersynthetic"} {
		middleware, err := New("http://127.0.0.1:1/api")
		require.NoError(t, err)
		app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
		app.Use(middleware.Authorization())
		app.Get("/", func(_ fiber.Ctx) error { t.Error("handler reached"); return nil })
		req := httptest.NewRequest(http.MethodGet, "/", nil)
		req.Header.Set("Authorization", header)
		resp, err := app.Test(req)
		require.NoError(t, err)
		assert.Equal(t, 401, resp.StatusCode)
		_ = resp.Body.Close()
	}
}

func TestNewRejectsUnsafeCoreURLs(t *testing.T) {
	t.Parallel()
	for _, endpoint := range []string{"", "/api", "ftp://core/api", "http://user:secret@core/api", "http://core/api?token=secret", "http://core/api#fragment"} {
		_, err := New(endpoint)
		assert.Error(t, err)
		assert.NotContains(t, err.Error(), "secret")
	}
}

func TestAuthorizationDoesNotFollowRedirectsOrWaitBeyondDeadline(t *testing.T) {
	t.Parallel()
	var forwarded atomic.Int32
	destination := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		forwarded.Add(1)
		w.WriteHeader(200)
	}))
	defer destination.Close()
	redirect := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, destination.URL, http.StatusFound)
	}))
	defer redirect.Close()
	middleware, err := New(redirect.URL)
	require.NoError(t, err)
	_, err = middleware.resolve(context.Background(), "synthetic-secret")
	require.Error(t, err)
	assert.Zero(t, forwarded.Load(), "redirect must never forward credentials")
	assert.NotContains(t, err.Error(), "synthetic-secret")

	blocked := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		<-r.Context().Done()
	}))
	defer blocked.Close()
	middleware, err = New(blocked.URL)
	require.NoError(t, err)
	middleware.client.Timeout = 20 * time.Millisecond
	_, err = middleware.resolve(context.Background(), "synthetic-secret")
	require.Error(t, err)
	assert.NotContains(t, err.Error(), "synthetic-secret")
}
