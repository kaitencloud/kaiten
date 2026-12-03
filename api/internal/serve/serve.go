// Package serve starts the Core HTTP process for the API entrypoint.
package serve

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kaitencloud/kaiten/api/config"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/database"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/http/server"
	"github.com/kaitencloud/kaiten/api/internal/platform/auth"
	"github.com/kaitencloud/kaiten/api/internal/platform/currentuser"
	"github.com/kaitencloud/kaiten/api/pkg/otelcommon"
)

// Main owns process-level configuration and the lifetime of both HTTP listeners.
// The edition's composition root supplies the concrete HTTP server constructor;
// the Community entrypoint supplies server.New unchanged.
func Main(buildServer func(context.Context, server.Dependencies, config.Config) (*server.Server, error)) {
	shutdown, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	if err := run(shutdown, buildServer); err != nil {
		slog.Error("server error", "error", err)
		os.Exit(1)
	}
}

func run(shutdown context.Context, buildServer func(context.Context, server.Dependencies, config.Config) (*server.Server, error)) error {
	// Keep worker contexts alive until Run has drained both HTTP listeners.
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	logger := otelcommon.NewLogger("warn", "json")
	slog.SetDefault(logger)

	// A missing opt-in leaves the legacy listener contract intact. A mounted
	// but empty token must not silently disable authentication.
	callbackToken, hasCallbackToken := os.LookupEnv("KAITEN_DAPR_CALLBACK_TOKEN")
	if hasCallbackToken && callbackToken == "" {
		return errors.New("KAITEN_DAPR_CALLBACK_TOKEN must not be empty when configured")
	}

	// Load configuration (no more global variable)
	cfg, err := config.LoadConfig()
	if err != nil {
		return fmt.Errorf("failed to load config: %w", err)
	}

	logger = otelcommon.NewLogger(cfg.Logging.Level, cfg.Logging.Format)
	slog.SetDefault(logger)

	// Initialize OpenTelemetry
	if err := setupTelemetry(ctx, cfg); err != nil {
		return fmt.Errorf("failed to setup telemetry: %w", err)
	}
	defer func() {
		shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer shutdownCancel()
		if err := otelcommon.Shutdown(shutdownCtx); err != nil {
			slog.Error("failed to shutdown telemetry", slog.String("error", err.Error()))
		}
	}()

	pool, err := setupDatabase(cfg)
	if err != nil {
		return fmt.Errorf("failed to setup database: %w", err)
	}
	defer pool.Close()

	// The Core authenticator, and only it. It holds no signing key at all, so the
	// public port has no code path that turns a platform credential into a
	// principal.
	//
	// Its counterpart is not built here and cannot be: authenticating a `ksm_` is a
	// database read through the identity module's credential cache, so the server
	// builds it from the application it constructs -- see
	// server.Dependencies.PlatformAuth. There is no platform signing key to pass any
	// more either; the JWT exchange it verified is gone.
	authenticator := auth.New()

	userProvider := &currentuser.ContextUserProvider{}

	app, err := buildServer(ctx, server.Dependencies{
		Auth:              authenticator,
		UserProvider:      userProvider,
		DB:                pool,
		Logger:            logger,
		DaprCallbackToken: callbackToken,
	}, *cfg)
	if err != nil {
		return fmt.Errorf("failed to initialize server: %w", err)
	}

	// Both ports are logged because both have to be reachable by something, and by
	// different somethings: the core port through the gateway, the platform port
	// from inside the cluster only.
	slog.Info("starting server",
		slog.Uint64("core_port", uint64(cfg.Server.Port)),
		slog.Uint64("platform_port", uint64(cfg.Server.PlatformPort)))
	return app.Run(shutdown)
}

func setupTelemetry(ctx context.Context, cfg *config.Config) error {
	return otelcommon.InitTracer(ctx, otelcommon.Config{
		Enabled:         cfg.Otel.Enabled,
		Endpoint:        cfg.Otel.Endpoint,
		MetricsEndpoint: cfg.Otel.MetricsEndpoint,
		ServiceName:     cfg.Otel.ServiceName,
		Insecure:        cfg.Otel.Insecure,
		Authorization:   cfg.Otel.Authorization,
		SamplingRatio:   cfg.Otel.TracesSamplingRatio,
	})
}

// setupDatabase connects to the database. Migrations are applied out of band by
// kaiten-admin-tools before this binary starts; readiness gates on the schema
// being current instead -- see server.setupApp's ReadinessProbe wiring.
func setupDatabase(cfg *config.Config) (*pgxpool.Pool, error) {
	return database.ConnectDB(cfg.Database.ConnectionString)
}
