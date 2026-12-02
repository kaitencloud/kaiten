// Package runtime runs the retained SaaS HTTP and Dapr role of kaiten-api.
package runtime

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/kaitencloud/kaiten/api/pkg/otelcommon"
	"github.com/kaitencloud/kaiten/api/pkg/secretfile"

	"github.com/gofiber/fiber/v3"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/kaitencloud/kaiten/api/ee/internal/database/saasdb"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/config"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/entitlementcheck"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/flagcheck"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/http/server"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/kaitenclient"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/demo/seed"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/auth"
)

// Run uses the existing SaaS settings and never opens the Core database or runs DDL.
func Run(shutdown context.Context) error {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	cfg, err := config.LoadConfig()
	if err != nil {
		return fmt.Errorf("load config: %w", err)
	}

	slog.SetDefault(otelcommon.NewLogger(cfg.Logging.Level, cfg.Logging.Format))

	// Traces and metrics. Until now saas-api imported otelcommon for its logger
	// alone and never called this, so it exported neither -- kaiten's server and
	// seeder both did, which is why the gap was easy to miss from the outside.
	//
	// Disabled is not an error: InitTracer installs a no-op provider, so every
	// instrumented call site keeps working and costs nothing.
	if err := otelcommon.InitTracer(ctx, otelcommon.Config{
		Enabled:         cfg.Otel.Enabled,
		Endpoint:        cfg.Otel.Endpoint,
		MetricsEndpoint: cfg.Otel.MetricsEndpoint,
		ServiceName:     cfg.Otel.ServiceName,
		Insecure:        cfg.Otel.Insecure,
		Authorization:   cfg.Otel.Authorization,
		SamplingRatio:   cfg.Otel.TracesSamplingRatio,
	}); err != nil {
		return fmt.Errorf("init telemetry: %w", err)
	}

	// Flush on the way out. The exporter batches, so without this the spans from
	// the last interval before a shutdown -- exactly the ones describing why a
	// pod went away -- are dropped.
	defer func() {
		shutdownCtx, cancelShutdown := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancelShutdown()

		if err := otelcommon.Shutdown(shutdownCtx); err != nil {
			slog.Error("telemetry shutdown", "error", err)
		}
	}()

	role, err := newRole(ctx, shutdown, *cfg, nil, nil)
	if err != nil {
		return err
	}
	defer role.Close()
	if shutdown.Err() != nil {
		return nil
	}
	slog.Info("starting retained SaaS role", "port", role.Port)
	return role.Server.Start(fmt.Sprintf(":%d", role.Port), fiber.ListenConfig{
		GracefulContext: shutdown,
		ShutdownTimeout: 30 * time.Second,
	})
}

// Role holds the retained HTTP surface and its dedicated database pool.
// Only the process entry point configures telemetry and signals.
type Role struct {
	Server *server.Server
	Port   uint
	pool   *pgxpool.Pool
	cancel context.CancelFunc
}

// NewUnified builds the same SaaS application without a broker callback. Core
// owns listener lifetime and receives the SaaS handler through its dispatcher.
func NewUnified(ctx context.Context, authorization auth.Middleware, demoCore *seed.Core) (*Role, error) {
	if authorization == nil {
		return nil, errors.New("unified SaaS requires an in-process Core authorization resolver")
	}
	cfg, err := config.LoadConfig()
	if err != nil {
		return nil, fmt.Errorf("load retained SaaS config: %w", err)
	}
	if !cfg.Svix.IdempotentBilling {
		return nil, fmt.Errorf("unified SaaS requires idempotent webhook usage reporting")
	}
	if cfg.Onboarding.Enabled || cfg.Kaiten.ClerkDeleteTokenFile != "" {
		return nil, errors.New("unified SaaS only supports the fleet profile, not onboarding or Clerk deletion")
	}
	if cfg.Demo.Enabled && demoCore == nil {
		return nil, errors.New("unified SaaS demo requires in-process Core operations")
	}
	if cfg.Kaiten.DogfoodingAPIURL == "" {
		return nil, errors.New("unified SaaS requires an explicit control-plane API URL")
	}
	return newRole(ctx, ctx, *cfg, authorization, demoCore)
}

func (r *Role) Ready(ctx context.Context) bool {
	probe, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()
	return r.pool.Ping(probe) == nil
}

func (r *Role) Close() {
	drain, stop := context.WithTimeout(context.Background(), 30*time.Second)
	defer stop()
	if err := r.Server.Stop(drain); err != nil {
		slog.Error("retained SaaS role shutdown failed", "error", err)
	}
	r.cancel()
	r.pool.Close()
}

func newRole(parent, startup context.Context, cfg config.Config, authorization auth.Middleware, demoCore *seed.Core) (role *Role, err error) {
	unifiedCDC := authorization != nil
	ctx, cancel := context.WithCancel(parent)
	defer func() {
		if role == nil {
			cancel()
		}
	}()
	poolConfig, err := saasdb.ParsePoolConfig(cfg.Database.ConnectionString)
	if err != nil {
		return nil, err
	}
	dialCtx, stopDial := context.WithTimeout(startup, 5*time.Second)
	pool, err := pgxpool.NewWithConfig(dialCtx, poolConfig)
	if err != nil {
		stopDial()
		return nil, errors.New("cannot open the dedicated SaaS database pool")
	}
	defer func() {
		if role == nil {
			pool.Close()
		}
	}()
	err = pool.Ping(dialCtx)
	stopDial()
	if err != nil {
		return nil, errors.New("cannot connect to the dedicated SaaS database")
	}

	// The path, not the token: the credential is a child of the platform
	// token, so rotating the parent replaces this file mid-process and a
	// value read once here would go stale with nothing to notice. ctx is
	// cancelled on SIGTERM below, which is what stops the watcher.
	// Only when a module reads a flag: the demo sandbox (demo-sandbox) or the
	// console's Plan & usage page (plan-billing). A deployment with neither
	// needs no checker -- and building it anyway would demand a privileged
	// kaiten credential that a fleet has no way to obtain.
	var flags *flagcheck.Checker
	if cfg.Demo.Enabled || cfg.PlanBilling.Enabled {
		flags, err = flagcheck.New(ctx, cfg.Kaiten.ControlPlaneAPIURL(), cfg.Kaiten.DogfoodingTokenFile)
		if err != nil {
			return nil, fmt.Errorf("build flag checker: %w", err)
		}
	}

	var clerkDeleteToken string
	if cfg.Kaiten.ClerkDeleteTokenFile != "" {
		clerkDeleteToken, err = readTokenFile(cfg.Kaiten.ClerkDeleteTokenFile)
		if err != nil {
			return nil, fmt.Errorf("read clerk delete token: %w", err)
		}
	}

	if !unifiedCDC {
		if cfg.Demo.Enabled {
			client, err := kaitenclient.New(cfg.Kaiten.APIURL)
			if err != nil {
				return nil, fmt.Errorf("build split demo Core client: %w", err)
			}
			demoCore = new(seed.NewSDKCore(client))
		}
		authorization, err = auth.New(cfg.Kaiten.APIURL)
		if err != nil {
			return nil, fmt.Errorf("build Core authorization resolver: %w", err)
		}
	}

	deps := server.Dependencies{
		UnifiedCDC:       unifiedCDC,
		Auth:             authorization,
		DB:               pool,
		DemoCore:         demoCore,
		Flags:            flags,
		ClerkDeleteToken: clerkDeleteToken,
	}

	// Only where webhooks are served: every webhooks route reads the caller's grant
	// on the control plane, and every event delivery sends to Svix is counted against
	// it, with the credential the flag checker uses. Assigned inside the branch so a deployment without
	// webhooks hands the server a nil interface, not a nil checker it would call.
	if cfg.Svix.APIKey != "" {
		quota, err := entitlementcheck.New(
			cfg.Kaiten.ControlPlaneAPIURL(),
			cfg.Kaiten.DogfoodingTokenFile,
		)
		if err != nil {
			return nil, fmt.Errorf("build webhook quota: %w", err)
		}
		deps.WebhookQuota = quota
		deps.WebhookEntitlements = quota
	}

	app, err := server.New(deps, cfg)
	if err != nil {
		return nil, fmt.Errorf("initialize server: %w", err)
	}

	return &Role{Server: app, Port: cfg.Server.ListenPort, pool: pool, cancel: cancel}, nil
}

func readTokenFile(path string) (string, error) {
	token, err := secretfile.Read(path)
	if err != nil {
		return "", err
	}
	if token == "" {
		return "", fmt.Errorf("token file %q is empty", path)
	}

	return token, nil
}
