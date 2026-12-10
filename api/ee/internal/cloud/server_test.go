package cloud

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/jackc/pgx/v5/pgxpool"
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

func TestUnifiedVendorRequiresLoopbackCallback(t *testing.T) {
	t.Setenv(unifiedSaaSEnv, "true")
	t.Setenv(unifiedProfileEnv, "vendor")
	t.Setenv(retainDeadLettersEnv, "true")
	_, err := NewServer(t.Context(), server.Dependencies{DaprCallbackToken: "fixture-token"}, config.Config{})
	require.ErrorContains(t, err, "unified vendor requires a pod-local Dapr callback port")
}

func TestUnifiedVendorRequiresCorePoolHeadroom(t *testing.T) {
	t.Setenv(unifiedSaaSEnv, "true")
	t.Setenv(unifiedProfileEnv, "vendor")
	t.Setenv(retainDeadLettersEnv, "true")
	t.Setenv(daprCallbackPortEnv, "3502")
	pool, err := pgxpool.New(t.Context(), "postgres://fixture@127.0.0.1:1/fixture?pool_max_conns=1")
	require.NoError(t, err)
	t.Cleanup(pool.Close)
	_, err = NewServer(t.Context(), server.Dependencies{DB: pool}, config.Config{})
	require.ErrorContains(t, err, "requires at least two Core database connections")
}

func TestDaprLoopbackInSplitAndUnifiedCloud(t *testing.T) {
	t.Setenv(unifiedSaaSEnv, "false")
	t.Setenv(retainDeadLettersEnv, "true")
	for _, port := range []string{"", "0", "-1", "65536", "127.0.0.1:3502"} {
		t.Setenv(daprCallbackPortEnv, port)
		_, err := NewServer(t.Context(), server.Dependencies{}, config.Config{})
		require.ErrorContains(t, err, "invalid "+daprCallbackPortEnv)
	}
	t.Setenv(daprCallbackPortEnv, "3502")
	split, err := NewServer(t.Context(), server.Dependencies{}, config.Config{})
	require.NoError(t, err, "split Core can retain the DLQ with loopback and no callback token")
	t.Cleanup(split.Close)
	res, err := split.Router().Test(httptest.NewRequest(http.MethodGet, "/dapr/subscribe", nil))
	require.NoError(t, err)
	_ = res.Body.Close()
	require.Equal(t, http.StatusNotFound, res.StatusCode)

	_, err = NewServer(t.Context(), server.Dependencies{DaprCallbackToken: "fixture"}, config.Config{})
	require.ErrorContains(t, err, "cannot be combined with KAITEN_DAPR_CALLBACK_TOKEN")

	t.Setenv(unifiedSaaSEnv, "true")
	t.Setenv(retainDeadLettersEnv, "false")
	_, err = NewServer(t.Context(), server.Dependencies{}, config.Config{})
	require.ErrorContains(t, err, "requires retention on an existing, bound CDC dead-letter queue")

	// Explicit retention and loopback let construction reach the SaaS config
	// loader without a token. That loader fails before any external dependency.
	t.Setenv(retainDeadLettersEnv, "true")
	t.Setenv(providerJWKSEnv, "https://fixture.invalid/.well-known/jwks.json")
	t.Setenv("SAAS_API_CONFIG_FILE", t.TempDir()+"/absent.yaml")
	_, err = NewServer(t.Context(), server.Dependencies{}, config.Config{})
	require.ErrorContains(t, err, "load retained SaaS config")
}

func TestCloudPreservesCoreAndPlatformRouteTables(t *testing.T) {
	t.Setenv(unifiedSaaSEnv, "false")
	t.Setenv(retainDeadLettersEnv, "false")
	t.Setenv(clerkGatewaySigningPathEnv, "")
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
