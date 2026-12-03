package server

import (
	"crypto/sha256"
	"crypto/subtle"
	"errors"

	"github.com/gofiber/fiber/v3"

	"github.com/kaitencloud/kaiten/api/config"
)

const daprCallbackHeader = "dapr-api-token"

func (d Dependencies) validateDaprCallbackPort(cfg config.Config) error {
	port := d.DaprCallbackPort
	if port == 0 {
		return nil
	}
	if d.DaprCallbackToken != "" {
		return errors.New("loopback and shared-token Dapr callbacks are mutually exclusive")
	}
	if port > 65535 || port == cfg.Server.Port || port == cfg.Server.PlatformPort ||
		(d.EditionListener != nil && port == d.EditionListener.Port) {
		return errors.New("dapr callback listener requires a valid port distinct from Core, Platform and SaaS")
	}
	return nil
}

// Register before Core authentication, including when the legacy mode shares
// the Core router. Loopback mode never adds callback routes to that router.
func (s *Server) setupDaprRoutes() fiber.Router {
	if s.deps.DaprCallbackPort != 0 {
		s.daprRouter = s.newRouter()
		// This is Dapr's app-channel health check, not the Core readiness probe.
		s.daprRouter.Get("/dapr/healthz", func(c fiber.Ctx) error { return c.SendStatus(fiber.StatusNoContent) })
		return s.daprRouter.Group("/dapr")
	}
	if token := s.deps.DaprCallbackToken; token != "" {
		return s.router.Group("/dapr", requireDaprCallbackToken(token))
	}
	return s.router.Group("/dapr")
}

func requireDaprCallbackToken(token string) fiber.Handler {
	want := sha256.Sum256([]byte(token))
	return func(c fiber.Ctx) error {
		values := c.Request().Header.PeekAll(daprCallbackHeader)
		if len(values) != 1 {
			return c.SendStatus(fiber.StatusUnauthorized)
		}
		got := sha256.Sum256(values[0])
		if subtle.ConstantTimeCompare(want[:], got[:]) != 1 {
			return c.SendStatus(fiber.StatusUnauthorized)
		}
		return c.Next()
	}
}
