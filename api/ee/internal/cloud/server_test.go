package cloud

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/config"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/http/server"
)

// Compare the complete live router tables rather than maintaining a partial
// Cloud deny list. The only preview delta is one GET on the tenant listener.
// Reuse the production constructors, but no socket, DB or provider is needed.
func TestUnifiedSaaSRequiresAuthenticatedCallbacks(t *testing.T) {
	t.Setenv(unifiedSaaSEnv, "true")
	t.Setenv(retainDeadLettersEnv, "false")
	_, err := NewServer(t.Context(), server.Dependencies{}, config.Config{})
	require.ErrorContains(t, err, "requires authenticated Dapr callbacks")
}

func TestUnifiedSaaSRequiresExistingDeadLetterRetention(t *testing.T) {
	t.Setenv(unifiedSaaSEnv, "true")
	t.Setenv(retainDeadLettersEnv, "false")
	_, err := NewServer(t.Context(), server.Dependencies{DaprCallbackToken: "fixture-token"}, config.Config{})
	require.ErrorContains(t, err, "requires retention on an existing, bound CDC dead-letter queue")
}

func TestCloudPreservesCoreAndPlatformRouteTables(t *testing.T) {
	t.Setenv(unifiedSaaSEnv, "false")
	t.Setenv(retainDeadLettersEnv, "false")
	t.Setenv(clerkGatewaySecretFile, "")
	core, err := server.New(t.Context(), server.Dependencies{}, config.Config{})
	require.NoError(t, err)
	t.Cleanup(core.Close)
	corePublic, corePlatform := serveRoutes(core.Router()), serveRoutes(core.PlatformRouter())
	require.Contains(t, corePublic, "GET /api/healthz")
	require.Contains(t, corePlatform, "GET /api/platform/me")
	require.NotContains(t, corePublic, "GET /api/demo/status")

	for _, tc := range []struct {
		name, setting string
		addsStatus    bool
	}{
		{name: "off by default"},
		{name: "explicitly disabled", setting: "false"},
		{name: "enabled preview", setting: "true", addsStatus: true},
		{name: "invalid configuration still protects the route", setting: "mistyped", addsStatus: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("KAITEN_EE_DEMO_STATUS_ENABLED", tc.setting)
			t.Setenv("SAAS_API_DATABASE_CONNECTION_STRING", "")
			cloud, err := NewServer(t.Context(), server.Dependencies{}, config.Config{})
			require.NoError(t, err)
			t.Cleanup(cloud.Close)
			want := slices.Clone(corePublic)
			if tc.addsStatus {
				want = append(want, "GET /api/demo/status")
				slices.Sort(want)
			}
			require.Equal(t, want, serveRoutes(cloud.Router()))
			require.Equal(t, corePlatform, serveRoutes(cloud.PlatformRouter()))

			// The same router that serves Core health also handles the EE read.
			res, err := cloud.Router().Test(httptest.NewRequest(http.MethodGet, "/api/healthz", nil), fiber.TestConfig{})
			require.NoError(t, err)
			_ = res.Body.Close()
			require.Equal(t, http.StatusOK, res.StatusCode)
			res, err = cloud.Router().Test(httptest.NewRequest(http.MethodGet, "/api/demo/status", nil), fiber.TestConfig{})
			require.NoError(t, err)
			_ = res.Body.Close()
			status := http.StatusNotFound
			if tc.addsStatus {
				status = http.StatusUnauthorized
				require.Equal(t, "no-store", res.Header.Get("Cache-Control"))
			}
			require.Equal(t, status, res.StatusCode)
		})
	}
}

func serveRoutes(app *fiber.App) []string {
	var out []string
	for _, route := range app.GetRoutes(true) {
		if route.Method != http.MethodHead && route.Method != http.MethodOptions {
			out = append(out, route.Method+" "+route.Path)
		}
	}
	slices.Sort(out)
	return out
}
