package runtime

import (
	"context"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/modules/postgres"

	"github.com/kaitencloud/kaiten/api/ee/internal/database/history"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/incomingwebhooks/clerk/common"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/onboarding"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/platform/auth"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/platform/principal"
)

// The sweep test doesn't receive a Clerk callback.
type unusedClerkDeletes struct{ common.Deleter }

type unusedControlPlane struct{ ControlPlane }

type blockingSweep struct {
	onboarding.CorePort
	started chan struct{}
	stopped chan struct{}
}

func (s blockingSweep) ListCompletedCheckoutSessions(ctx context.Context) ([]onboarding.CheckoutSession, error) {
	close(s.started)
	<-ctx.Done()
	close(s.stopped)
	return nil, ctx.Err()
}

func TestVendorReadinessAndCheckoutShutdown(t *testing.T) {
	image := os.Getenv("KAITEN_TEST_RETAINED_SAAS_POSTGRES_IMAGE")
	if image == "" {
		t.Skip("set KAITEN_TEST_RETAINED_SAAS_POSTGRES_IMAGE to run the disposable database fixture")
	}
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	defer cancel()
	pg, err := postgres.Run(ctx, image, postgres.BasicWaitStrategies())
	testcontainers.CleanupContainer(t, pg)
	require.NoError(t, err)
	dsn, err := pg.ConnectionString(ctx, "sslmode=disable")
	require.NoError(t, err)
	require.NoError(t, history.Up(ctx, dsn))

	requests := make(chan string, 1)
	core := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests <- r.URL.Path
		http.Error(w, "unexpected HTTP call to Core", http.StatusBadGateway)
	}))
	sweep := blockingSweep{started: make(chan struct{}), stopped: make(chan struct{})}
	defer core.Close()

	dir := t.TempDir()
	file := func(name, value string) string {
		t.Helper()
		path := filepath.Join(dir, name)
		require.NoError(t, os.WriteFile(path, []byte(value), 0o600))
		return path
	}
	const sweepToken = "fixture-sweep-credential"
	signing := func(name string) string {
		return file(name, "whsec_"+base64.StdEncoding.EncodeToString([]byte("fixture-"+name)))
	}
	for key, value := range map[string]string{
		"SAAS_API_CONFIG_FILE":                            file("saas.yaml", "{}"),
		"SAAS_API_LISTEN_PORT":                            "8080",
		"SAAS_API_DATABASE_CONNECTION_STRING":             dsn,
		"KAITEN_API_URL":                                  core.URL + "/api",
		"KAITEN_DOGFOODING_API_URL":                       core.URL + "/api",
		"SAAS_API_DOGFOODING_TOKEN_FILE":                  file("reader", "fixture-dogfooding-credential"),
		"SAAS_API_ONBOARDING_KBK_TOKEN_FILE":              file("sweeper", sweepToken),
		"SAAS_API_CLERK_DELETE_TOKEN_FILE":                file("deletion", "fixture-deletion-credential"),
		"SAAS_API_CLERK_APPLICATION_KEY_DIR":              dir,
		"SAAS_API_SVIX_ENVIRONMENT_KEY_DIR":               dir,
		"SAAS_API_ONBOARDING_SVIX_SIGNING_SECRET_PATH":    signing("onboarding-signing"),
		"SAAS_API_WEBHOOKS_SVIX_SIGNING_SECRET_PATH":      signing("svix-signing"),
		"SAAS_API_CLERK_WEBHOOK_SVIX_SIGNING_SECRET_PATH": signing("clerk-signing"),
		"SAAS_API_ONBOARDING_ENABLED":                     "true",
		"SAAS_API_ONBOARDING_CHECKOUT_ZONE_SLUG":          "synthetic-zone",
		"SAAS_API_ONBOARDING_CHECKOUT_SWEEP_INTERVAL":     "1h",
		"SAAS_API_IDEMPOTENT_WEBHOOK_BILLING":             "false", // Legacy env cannot disable keyed delivery.
		"SAAS_API_DEMO_ENABLED":                           "false",
		"SVIX_API_KEY":                                    "fixture-only",
		"OTEL_ENABLED":                                    "false",
	} {
		t.Setenv(key, value)
	}

	role, err := NewUnified(ctx, "vendor", auth.Resolver(func(context.Context, string) (*principal.Principal, error) {
		panic("worker must use its scoped client, not organization auth")
	}), CorePorts{
		Onboarding: func(path string) onboarding.CorePort {
			require.Equal(t, filepath.Join(dir, "sweeper"), path)
			return sweep
		},
		ClerkDeletes: func(bearer string) common.Deleter {
			require.Equal(t, "fixture-deletion-credential", bearer)
			return unusedClerkDeletes{}
		},
		ControlPlane: unusedControlPlane{},
	})
	require.NoError(t, err)
	closeRole := sync.OnceFunc(role.Close)
	defer closeRole()
	select {
	case <-sweep.started:
		t.Fatal("sweep started before Core was bound")
	default:
	}
	role.Server.StartCheckoutSweep()
	select {
	case <-sweep.started:
	case <-ctx.Done():
		t.Fatal("checkout sweep did not reach its local port")
	}
	require.True(t, role.Ready(ctx), "the vendor listener must not wait on the checkout sweep")
	closeRole()
	select {
	case <-sweep.stopped:
	case <-ctx.Done():
		t.Fatal("checkout sweep call was not canceled when the role stopped")
	}
	select {
	case path := <-requests:
		t.Fatalf("unified vendor reached Core over HTTP: %s", path)
	default:
	}
}
