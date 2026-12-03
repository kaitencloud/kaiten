// Package cloud wires the EE features into the Core serving process.
package cloud

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kaitencloud/kaiten/api/config"
	"github.com/kaitencloud/kaiten/api/ee/internal/cloudops/clerk"
	"github.com/kaitencloud/kaiten/api/ee/internal/cloudops/demo"
	"github.com/kaitencloud/kaiten/api/ee/internal/coreports/demoadapter"
	"github.com/kaitencloud/kaiten/api/ee/internal/database/saasdb"
	legacyauth "github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/auth"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/runtime"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/http/server"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/services"
	"github.com/kaitencloud/kaiten/api/internal/kaiten"
	"github.com/kaitencloud/kaiten/api/internal/platform/auth"
	"github.com/kaitencloud/kaiten/api/pkg/secretfile"
)

const (
	unifiedSaaSEnv       = "KAITEN_EE_UNIFIED_SAAS"
	unifiedProfileEnv    = "KAITEN_EE_UNIFIED_SAAS_PROFILE"
	retainDeadLettersEnv = "KAITEN_EE_RETAIN_CDC_DEAD_LETTERS"
	daprCallbackPortEnv  = "KAITEN_EE_DAPR_CALLBACK_PORT"
)

// NewServer supplies the Cloud-only routes, listeners and CDC handlers.
func NewServer(ctx context.Context, deps server.Dependencies, cfg config.Config) (*server.Server, error) {
	profile := os.Getenv(unifiedProfileEnv)
	var unified bool
	if raw := os.Getenv(unifiedSaaSEnv); raw != "" {
		var err error
		unified, err = strconv.ParseBool(raw)
		if err != nil {
			return nil, fmt.Errorf("invalid %s setting", unifiedSaaSEnv)
		}
	}
	if raw, set := os.LookupEnv(daprCallbackPortEnv); set {
		port, err := strconv.ParseUint(raw, 10, 16)
		if err != nil || port == 0 {
			return nil, fmt.Errorf("invalid %s setting: expected a port from 1 to 65535", daprCallbackPortEnv)
		}
		deps.DaprCallbackPort = uint(port)
	}
	if deps.DaprCallbackPort != 0 && deps.DaprCallbackToken != "" {
		return nil, fmt.Errorf("%s cannot be combined with KAITEN_DAPR_CALLBACK_TOKEN", daprCallbackPortEnv)
	}
	protectedCallbacks := deps.DaprCallbackToken != "" || deps.DaprCallbackPort != 0
	if raw := os.Getenv(retainDeadLettersEnv); raw != "" {
		retain, err := strconv.ParseBool(raw)
		if err != nil {
			return nil, fmt.Errorf("invalid %s setting", retainDeadLettersEnv)
		}
		deps.RetainCDCDeadLetters = retain
	}
	if (unified || deps.RetainCDCDeadLetters) && !protectedCallbacks {
		return nil, fmt.Errorf("Cloud requires authenticated Dapr callbacks or a dedicated Dapr loopback listener")
	}
	if profile != "" && !unified {
		return nil, fmt.Errorf("%s requires %s", unifiedProfileEnv, unifiedSaaSEnv)
	}
	if unified {
		if profile == "vendor" && deps.DaprCallbackPort == 0 {
			return nil, fmt.Errorf("unified vendor requires a pod-local Dapr callback port")
		}
		if !deps.RetainCDCDeadLetters {
			return nil, fmt.Errorf("%s requires retention on an existing, bound CDC dead-letter queue", unifiedSaaSEnv)
		}
		verify, err := newProviderJWTVerifier(ctx, os.Getenv(providerJWKSEnv), nil)
		if err != nil {
			return nil, err
		}
		port := &organizationPort{}
		var core *kaiten.Kaiten // Assigned at startup before either listener serves.
		demoCore := demoadapter.New(func() *kaiten.Kaiten { return core }, port.caller)
		role, err := runtime.NewUnified(ctx, profile, legacyauth.Resolver(port.legacyAuthorization), &demoCore)
		if err != nil {
			return nil, err
		}
		deps.BindEditionCore = func(app *kaiten.Kaiten, newCredentials func(auth.ProviderJWTVerifier) *auth.OrganizationCredentials) {
			core = app
			port.credentials = newCredentials(verify)
		}
		deps.EditionListener = &server.EditionListener{
			App: role.Server.Router(), Port: role.Port,
			Ready: role.Ready, Close: sync.OnceFunc(role.Close),
		}
		deps.CDCConsumers = append(deps.CDCConsumers, role.Server.Consumer())
	}
	raw := os.Getenv("KAITEN_EE_DEMO_STATUS_ENABLED")
	if raw != "" {
		enabled, err := strconv.ParseBool(raw)
		if err != nil {
			slog.WarnContext(ctx, "demo status is unavailable: invalid enable setting")
			deps.RegisterTenantRoutes = func(router fiber.Router, _ services.PlatformFlags) func() {
				demo.RegisterStatus(router, nil, nil)
				return nil
			}
		} else if enabled {
			deps.RegisterTenantRoutes = registerDemoStatus(ctx, os.Getenv("SAAS_API_DATABASE_CONNECTION_STRING"))
		}
	}
	s, err := server.New(ctx, deps, cfg)
	if err != nil {
		if deps.EditionListener != nil && deps.EditionListener.Close != nil {
			deps.EditionListener.Close()
		}
		return nil, err
	}
	if file := os.Getenv(clerkGatewaySecretFile); file != "" {
		var verifier clerk.Verifier
		if filepath.IsAbs(file) && filepath.Clean(file) == file && strings.TrimSpace(file) == file {
			// Reload the mounted key per check, including after Kubernetes rotates
			// it. Never default to another provider or fleet key.
			verifier, _ = clerk.NewSvixVerifier(func(context.Context) (string, error) {
				return secretfile.Read(file)
			})
		} else {
			slog.WarnContext(ctx, "Clerk gateway check is unavailable: invalid signing key file setting")
		}
		// Outside /api on the private listener. This is not the receipt route
		// and it cannot invoke a deleter or demand a Platform bearer.
		clerk.RegisterGatewayCheck(s.PlatformRouter(), verifier)
	}
	return s, nil
}

const clerkGatewaySecretFile = "KAITEN_EE_KBK_CLERK_GATEWAY_SIGNING_SECRET_FILE"

func registerDemoStatus(ctx context.Context, dsn string) func(fiber.Router, services.PlatformFlags) func() {
	return func(router fiber.Router, flags services.PlatformFlags) func() {
		// Use a separate store. Never default to Core, ambient transactions or
		// libpq's in-process environment defaults when the EE DSN is missing.
		if strings.TrimSpace(dsn) == "" || flags == nil {
			slog.WarnContext(ctx, "demo status is unavailable: SaaS DSN and trusted flag source are required")
			demo.RegisterStatus(router, nil, nil)
			return nil
		}
		cfg, err := saasdb.ParsePoolConfig(dsn)
		if err != nil {
			// Parse errors can contain credentials, so log neither DSN nor error.
			slog.WarnContext(ctx, "demo status is unavailable: invalid SaaS database configuration")
			demo.RegisterStatus(router, nil, nil)
			return nil
		}
		cfg.MaxConns, cfg.MinConns, cfg.MinIdleConns = 4, 0, 0
		cfg.ConnConfig.ConnectTimeout = 2 * time.Second
		cfg.ConnConfig.RuntimeParams["default_transaction_read_only"] = "on"
		pool, err := pgxpool.NewWithConfig(ctx, cfg)
		if err != nil {
			slog.WarnContext(ctx, "demo status is unavailable: cannot configure SaaS database pool")
			demo.RegisterStatus(router, nil, nil)
			return nil
		}
		demo.RegisterStatus(router, flags, demo.NewRunReader(pool))
		return pool.Close
	}
}
