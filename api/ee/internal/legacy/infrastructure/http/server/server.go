// Package server bootstraps saas-api's fiber + huma HTTP server, mirroring
// kaiten's own internal/infrastructure/http/server: same auth-middleware
// wiring, same RFC 9457 error handling, same "modules register their own
// routes" pattern, same by-hand Dapr HTTP pub/sub contract (see /dapr
// group below and pkg/subscribers). Trimmed down to what saas-api actually
// needs today — no GraphQL, no OTel tracing — those get added when a
// module that needs them lands here.
package server

import (
	"context"
	"fmt"
	"log/slog"
	"strings"

	otelfiber "github.com/gofiber/contrib/v3/otel"
	"github.com/gofiber/fiber/v3"
	fiberrecover "github.com/gofiber/fiber/v3/middleware/recover"
	"github.com/jackc/pgx/v5/pgxpool"
	sdk "github.com/kaitencloud/sdk-go"
	svix "github.com/svix/svix-webhooks/go"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/config"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/flagcheck"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/inbox"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/rundb"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/sqlc"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/betafeatures"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/demo"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/demo/seed"
	clerkwebhooks "github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/incomingwebhooks/clerk"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/onboarding"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/delivery"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/plansession"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/auth"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/svixauth"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/cdc"
	"github.com/kaitencloud/kaiten/api/pkg/fiberapi"
	"github.com/kaitencloud/kaiten/api/pkg/subscribers"
)

type Dependencies struct {
	// UnifiedCDC leaves all broker delivery on the Core dispatcher.
	UnifiedCDC bool
	Auth       auth.Middleware
	DB         *pgxpool.Pool
	DemoCore   *seed.Core
	Flags      *flagcheck.Checker
	// WebhookQuota counts each webhook event delivery sends against the
	// organization's licence (internal/infrastructure/entitlementcheck). Required
	// wherever webhooks are served, which is wherever SVIX_API_KEY is set; nil
	// otherwise.
	WebhookQuota delivery.Quota
	// WebhookEntitlements reads whether the caller's licence grants any webhook
	// events, in front of every webhooks route. Required with WebhookQuota; the
	// same checker serves both.
	WebhookEntitlements subscriptions.Entitlements
	// ClerkDeleteToken authenticates incomingwebhooks/clerk against
	// kaiten's public API — a system service-account token scoped to
	// delete:organizations/memberships/users, fixed at construction (like
	// flagcheck's dogfooding token), never a per-caller forwarded JWT.
	// Empty disables that module, same as SvixAPIKey.
	ClerkDeleteToken string
}

type Server struct {
	router   *fiber.App
	deps     Dependencies
	cfg      config.Config
	demo     *demo.UseCases
	consumer cdc.Consumer
	// stopCheckoutSweep ends onboarding's checkout sweep; nil when onboarding
	// is not registered.
	stopCheckoutSweep context.CancelFunc
	checkoutSweepDone chan struct{}
}

func New(deps Dependencies, cfg config.Config) (*Server, error) {
	if deps.Auth == nil {
		return nil, fmt.Errorf("auth middleware is required")
	}

	if deps.UnifiedCDC && strings.TrimSpace(cfg.Svix.APIKey) == "" {
		return nil, fmt.Errorf("unified SaaS requires SVIX_API_KEY for webhook delivery")
	}
	if cfg.Svix.IdempotentBilling && strings.TrimSpace(cfg.Svix.APIKey) == "" {
		return nil, fmt.Errorf("idempotent webhook billing requires SVIX_API_KEY")
	}

	s := &Server{deps: deps, cfg: cfg}
	if err := s.setupApp(); err != nil {
		return nil, err
	}
	return s, nil
}

func (s *Server) setupApp() error {
	s.router = fiber.New(fiber.Config{
		ErrorHandler: fiberapi.SetErrorHandler(),
		// Matches kaiten/api's own router. Fiber defaults ReadBufferSize to
		// 4 KiB (DefaultReadBufferSize), and a browser request carrying Clerk's
		// session cookies does not fit in it — fasthttp rejects the request
		// with 431 while parsing headers, before any middleware or handler
		// runs, so nothing here can see it or log it usefully.
		//
		// kaiten/api hit exactly this and raised the same value ("increase
		// fiber buffer size to 32K for clerk large headers"). saas-api never
		// did, because nothing browser-facing was routed to it: its own paths
		// were reached under a /saas-api prefix the app never called with a
		// session, and everything else it serves is server-to-server (Svix,
		// Dapr, ext_authz). Serving /api/webhooks and /api/demo under kaiten's
		// own /api made this process browser-facing for the first time, and
		// the 4 KiB default became reachable in one step.
		ReadBufferSize: 32768,
	})

	// Panic recovery — must be first so it wraps all subsequent middleware/handlers
	s.router.Use(fiberrecover.New(fiberrecover.Config{
		EnableStackTrace: true,
		StackTraceHandler: func(c fiber.Ctx, e any) {
			slog.ErrorContext(
				c.Context(), "panic recovered",
				slog.Any("panic", e),
				slog.String("method", c.Method()),
				slog.String("path", c.Path()),
			)
		},
	}))

	// What actually produces telemetry. InitTracer in cmd/server installs the
	// providers; this is what creates spans and http.server.* metrics on them.
	//
	// The two are easy to mistake for one. Configuring the exporter alone gives
	// a process that connects to the collector, exports nothing, and reports no
	// error -- which is precisely how saas-api looked after the exporter landed
	// and before this did: otel enabled, credentials good, zero rows.
	//
	// Same middleware and same position as kaiten's own router, immediately
	// after panic recovery: the span has to be established before anything
	// downstream wants to log with a trace id.
	s.router.Use(otelfiber.Middleware())

	s.router.Get("/healthz", func(c fiber.Ctx) error {
		return c.SendStatus(fiber.StatusOK)
	})

	// Dapr and webhooks groups are created before any auth middleware —
	// same as kaiten's own server — since both are trusted by a different
	// mechanism than a forwarded end-user JWT (the Dapr sidecar itself, and
	// the upstream Envoy ext_authz Svix check, respectively).
	var daprGroup fiber.Router
	if !s.deps.UnifiedCDC {
		daprGroup = s.router.Group("/dapr")
	}
	webhooksGroup := s.router.Group("/webhooks")

	// Envoy's ext_authz SecurityPolicy calls these internal-only routes to
	// verify a Svix signature before proxying the real request through to
	// /webhooks/* or /webhooks/clerk/* — never reached directly by an
	// external caller (only from inside the cluster, by Envoy itself). See
	// internal/platform/svixauth's package doc for the full contract.
	svixauth.RegisterAPI(s.router, s.cfg.Svix.WebhooksSigningSecretPath, s.cfg.Svix.ClerkWebhookSigningSecretPath)

	apiGroup := s.router.Group("/api")

	apiGroup.Use(s.deps.Auth.Authorization())

	// CORS is owned entirely by the reverse proxy in front of this service
	// (Envoy) — see docker/envoy/kaiten*.yaml.tmpl in kaiten. An app-level
	// policy here would be a second, independently configured enforcement
	// point for the same decision — kaiten/api's own server has no
	// equivalent middleware either, for the same reason.

	queries := sqlc.New(s.deps.DB)
	runs := rundb.New(queries, rundb.DefaultLeaseTTL)
	inboxStore := inbox.New(s.deps.DB)
	// Registered only where there is a demo sandbox to serve. It used to be
	// unconditional, which put /api/demo on every deployment -- including the
	// fleets that have no demo product and no credential to evaluate its flag
	// with. Deps.Flags is nil when this is off, and nothing else reads it.
	if s.cfg.Demo.Enabled {
		if s.deps.DemoCore == nil {
			return fmt.Errorf("demo requires Core operations")
		}
		demoUseCases := demo.NewUseCases(*s.deps.DemoCore, s.deps.Flags, runs)
		demoUseCases.RegisterAPI(apiGroup)
		s.demo = demoUseCases
	}

	// The console's Plan & usage page: only where this deployment serves it,
	// since it mints KbK customer sessions with the dogfooding credential.
	if s.cfg.PlanBilling.Enabled {
		if s.deps.Flags == nil {
			return fmt.Errorf("plansession: plan_billing.enabled is true but no flag checker was provided to read the plan-billing flag with")
		}
		plansession.NewUseCase(s.cfg.Kaiten.ControlPlaneAPIURL(), s.cfg.Kaiten.DogfoodingTokenFile, s.deps.Flags).RegisterAPI(apiGroup)
	}

	// The console's beta settings: only where this deployment serves them,
	// since they write the organization's KbK instance with the dogfooding
	// credential. No flag checker: the flag's stage, read per call, is the gate.
	if s.cfg.BetaFeatures.Enabled {
		betafeatures.NewUseCase(s.cfg.Kaiten.ControlPlaneAPIURL(), s.cfg.Kaiten.DogfoodingTokenFile).RegisterAPI(apiGroup)
	}

	// Dapr subscribers are collected across every module that has one, then
	// mounted exactly once — GET /dapr/subscribe must list all of them in a
	// single response, not overwrite itself per module.
	var daprSubs []subscribers.DaprHTTPSubscriber

	if s.cfg.Svix.APIKey != "" {
		// Fatal rather than skipped, like onboarding below: delivery with no
		// licence to count against would send nothing at all.
		if s.deps.WebhookQuota == nil || s.deps.WebhookEntitlements == nil {
			return fmt.Errorf("outboundwebhooks: SVIX_API_KEY is set but no licence checker was provided to gate webhooks and count their events against the organization's licence")
		}

		svixClient, err := svix.New(s.cfg.Svix.APIKey, nil)
		if err != nil {
			if s.deps.UnifiedCDC {
				return fmt.Errorf("configure the edition CDC consumer: %w", err)
			}
			slog.Error("failed to create Svix client, outboundwebhooks module not registered", "error", err)
		} else {
			subscriptions.NewUseCases(svixClient, s.deps.WebhookEntitlements).RegisterAPI(apiGroup)
			var handler *delivery.Handler
			if s.cfg.Svix.IdempotentBilling {
				quota, ok := s.deps.WebhookQuota.(delivery.IdempotentQuota)
				if !ok {
					return fmt.Errorf("outboundwebhooks: idempotent billing requires a keyed usage reporter")
				}
				handler = delivery.NewIdempotentHandler(svixClient, inboxStore, quota)
			} else {
				handler = delivery.NewHandler(svixClient, inboxStore, s.deps.WebhookQuota)
			}
			if s.deps.UnifiedCDC {
				s.consumer = handler
			} else {
				daprSubs = append(daprSubs, delivery.RegisterSubscriber(daprGroup, handler))
			}

			// Registered separately from the two above, and only when this
			// deployment says it onboards. They shared a switch because the
			// vendor's own deployment does both; a fleet serves webhooks for
			// its customers and onboards nobody, and forcing it to configure
			// an onboarding endpoint it must never receive is a live route
			// with a trust boundary nobody is watching.
			if s.cfg.Onboarding.Enabled {
				// No svixClient: that one is this deployment's own
				// environment, which subscriptions and delivery above are
				// right to share. Onboarding provisions for a customer, in the
				// environment their fleet's deployment zone names, and builds
				// its own client per delivery from the key mounted for it.
				onboardingHandler, err := onboarding.NewUseCase(
					s.cfg.Clerk.ApplicationKeyDir,
					s.cfg.Svix.EnvironmentKeyDir,
					s.cfg.Svix.OnboardingSigningSecretPath,
					s.cfg.Kaiten.APIURL,
					s.cfg.Kaiten.OnboardingKbKTokenFile,
					onboarding.CheckoutSettings{
						ZoneSlug:      s.cfg.Onboarding.CheckoutZoneSlug,
						CleanupAfter:  s.cfg.Onboarding.CheckoutCleanupAfter,
						SweepInterval: s.cfg.Onboarding.CheckoutSweepInterval,
					},
				)
				if err != nil {
					// Unlike the other optional modules in this function,
					// onboarding cannot start half-configured: its only auth
					// boundary is the signing secret it verifies against (see
					// svix_verifier.go), so a missing/empty secret must stop
					// the process, not skip registration and leave a route with
					// no caller-facing signal that verification is broken.
					//
					// Still fatal WHEN ENABLED. The gate above chooses whether
					// to onboard at all; it does not soften what a configured
					// onboarding requires.
					return fmt.Errorf("register onboarding module: %w", err)
				}
				onboardingHandler.RegisterAPI(s.router)
				// The checkout sweep lives as long as the server: Stop ends it.
				sweepCtx, stopSweep := context.WithCancel(context.Background())
				s.stopCheckoutSweep = stopSweep
				s.checkoutSweepDone = make(chan struct{})
				go func() {
					defer close(s.checkoutSweepDone)
					onboardingHandler.RunCheckoutSweep(sweepCtx)
				}()
			} else {
				slog.Info("onboarding is disabled, POST /onboarding is not registered")
			}
		}
	} else {
		slog.Warn("SVIX_API_KEY not set, outboundwebhooks and onboarding modules not registered")
	}

	// Organizations, users and memberships live on kaiten's Platform API, and
	// the ClerkDeleteToken is a platform credential — so this is a
	// PlatformClient against KAITEN_PLATFORM_API_URL, not an sdk.Client
	// against the Core URL. It used to be the latter, which is why no Clerk
	// deletion event has ever been applied.
	switch {
	case s.deps.ClerkDeleteToken == "":
		slog.Warn("SAAS_API_CLERK_DELETE_TOKEN_FILE not set, incomingwebhooks/clerk module not registered")
	case s.cfg.Kaiten.PlatformAPIURL == "":
		slog.Warn("KAITEN_PLATFORM_API_URL not set, incomingwebhooks/clerk module not registered")
	default:
		clerkKaitenClient, err := sdk.NewPlatformClient(
			s.cfg.Kaiten.PlatformAPIURL,
			sdk.WithBearerToken(s.deps.ClerkDeleteToken),
		)
		if err != nil {
			if s.deps.UnifiedCDC {
				return fmt.Errorf("configure Clerk deletion Platform client: %w", err)
			}
			slog.Error("failed to build kaiten platform client for incomingwebhooks/clerk, module not registered", "error", err)
		} else {
			if s.deps.UnifiedCDC {
				verify := svixauth.NewHandler(svixauth.NewVerifier(s.cfg.Svix.ClerkWebhookSigningSecretPath))
				webhooksGroup.Use("/clerk", verify.Require)
			}
			clerkwebhooks.RegisterAPI(webhooksGroup, clerkKaitenClient)
		}
	}

	if !s.deps.UnifiedCDC {
		subscribers.Mount(daprGroup, daprSubs)
	}
	return nil
}

// Router keeps the retained HTTP contract separate from the Core listeners.
func (s *Server) Router() *fiber.App { return s.router }

// Consumer returns the edition handler only when it will use the Core stream.
func (s *Server) Consumer() cdc.Consumer { return s.consumer }

func (s *Server) Start(addr string, cfg fiber.ListenConfig) error {
	return s.router.Listen(addr, cfg)
}

// Stop shuts down the HTTP router (draining in-flight requests up to ctx's
// deadline), then waits for any in-flight demo seed/reset background runs
// to finish, bounded by the same ctx. A drain that doesn't finish in time
// is logged, not fatal — refusing to exit would only trade one failure
// mode (a stuck run) for another (a process that never stops); rundb's
// lease TTL is the backstop for a run that outlives shutdown entirely.
func (s *Server) Stop(ctx context.Context) error {
	if s.stopCheckoutSweep != nil {
		s.stopCheckoutSweep()
	}
	err := s.router.ShutdownWithContext(ctx)

	if s.demo != nil {
		if waitErr := s.demo.Shutdown(ctx); waitErr != nil {
			slog.WarnContext(ctx, "demo module: in-flight seed/reset runs did not finish before shutdown deadline", "error", waitErr)
		}
	}

	if s.checkoutSweepDone != nil {
		select {
		case <-s.checkoutSweepDone:
		case <-ctx.Done():
			slog.WarnContext(ctx, "onboarding: checkout sweep did not stop before shutdown deadline")
		}
	}
	return err
}
