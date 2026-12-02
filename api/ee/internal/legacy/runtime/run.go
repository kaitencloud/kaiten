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

	poolConfig, err := saasdb.ParsePoolConfig(cfg.Database.ConnectionString)
	if err != nil {
		return err
	}
	dialCtx, stopDial := context.WithTimeout(shutdown, 5*time.Second)
	pool, err := pgxpool.NewWithConfig(dialCtx, poolConfig)
	if err != nil {
		stopDial()
		return errors.New("cannot open the dedicated SaaS database pool")
	}
	defer pool.Close()
	err = pool.Ping(dialCtx)
	stopDial()
	if err != nil {
		return errors.New("cannot connect to the dedicated SaaS database")
	}

	kaitenClient, err := kaitenclient.New(cfg.Kaiten.APIURL)
	if err != nil {
		return fmt.Errorf("build kaiten client: %w", err)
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
			return fmt.Errorf("build flag checker: %w", err)
		}
	}

	var clerkDeleteToken string
	if cfg.Kaiten.ClerkDeleteTokenFile != "" {
		clerkDeleteToken, err = readTokenFile(cfg.Kaiten.ClerkDeleteTokenFile)
		if err != nil {
			return fmt.Errorf("read clerk delete token: %w", err)
		}
	}

	authorization, err := auth.New(cfg.Kaiten.APIURL)
	if err != nil {
		return fmt.Errorf("build Core authorization resolver: %w", err)
	}

	deps := server.Dependencies{
		Auth:             authorization,
		DB:               pool,
		KaitenClient:     kaitenClient,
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
			return fmt.Errorf("build webhook quota: %w", err)
		}
		deps.WebhookQuota = quota
		deps.WebhookEntitlements = quota
	}

	app, err := server.New(deps, *cfg)
	if err != nil {
		return fmt.Errorf("initialize server: %w", err)
	}

	defer func() {
		drain, stop := context.WithTimeout(context.Background(), 30*time.Second)
		defer stop()
		if err := app.Stop(drain); err != nil {
			slog.Error("retained SaaS role shutdown failed", "error", err)
		}
	}()
	if shutdown.Err() != nil {
		return nil
	}
	slog.Info("starting retained SaaS role", "port", cfg.Server.ListenPort)
	return app.Start(fmt.Sprintf(":%d", cfg.Server.ListenPort), fiber.ListenConfig{
		GracefulContext: shutdown,
		ShutdownTimeout: 30 * time.Second,
	})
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
