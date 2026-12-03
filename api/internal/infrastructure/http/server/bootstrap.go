package server

import (
	"context"
	"net/http"
	"strings"

	"github.com/gofiber/fiber/v3"
	"github.com/gofiber/fiber/v3/middleware/adaptor"

	httpapi "github.com/kaitencloud/kaiten/api/internal/infrastructure/http/api"
	"github.com/kaitencloud/kaiten/api/internal/kaiten"
	"github.com/kaitencloud/kaiten/api/internal/platform/auth"
	"github.com/kaitencloud/kaiten/api/internal/platform/jit"
)

// BootstrapHandlers builds the two production REST stacks only. The caller
// owns the worker-free application. These handlers are for process-local use
// only; there are no probes, connector registration, listeners or Dapr routes.
func BootstrapHandlers(ctx context.Context, app *kaiten.Kaiten) (core, platform http.Handler) {
	s := &Server{
		app:                     app,
		organizationProvisioner: jit.NewProvisioner(app.InProcess()),
		deps:                    Dependencies{Auth: auth.New()},
	}
	s.router, s.platformRouter = s.newRouter(), s.newRouter()
	for _, router := range []*fiber.App{s.router, s.platformRouter} {
		// Fiber's net/http adaptor does not carry the request context across.
		router.Use(func(c fiber.Ctx) error {
			c.SetContext(ctx)
			return c.Next()
		})
	}
	s.setupAPI()
	apiGroup := s.setupCoreRoutes()
	s.setupPlatformRoutes()
	httpapi.Register(httpapi.Deps{Core: s.api, Platform: s.platformAPI, Router: apiGroup, App: app})
	coreRouter := adaptor.FiberApp(s.router)
	core = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// In production Envoy exchanges ksh_ for the internal JWT. The local
		// client must do the same exchange, never supply its own internal JWT.
		r = r.Clone(r.Context())
		// There is no provider JWT verifier or session-cookie path in the Job.
		r.Header.Del("Cookie")
		header := r.Header.Get("Authorization")
		if header != "" {
			plaintext, ok := strings.CutPrefix(header, "Bearer ")
			if !ok {
				http.Error(w, "invalid organization credential", http.StatusUnauthorized)
				return
			}
			verified, err := app.OrganizationTokenValidator().ValidateToken(r.Context(), plaintext)
			if err != nil || verified == nil || !verified.Valid || verified.JWTToken == "" {
				http.Error(w, "invalid organization credential", http.StatusUnauthorized)
				return
			}
			r.Header.Set("Authorization", "Bearer "+verified.JWTToken)
		}
		coreRouter.ServeHTTP(w, r)
	})
	return core, adaptor.FiberApp(s.platformRouter)
}
