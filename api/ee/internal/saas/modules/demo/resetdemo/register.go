package resetdemo

import (
	"github.com/gofiber/fiber/v3"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/background"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/flagcheck"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/rundb"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/seed"
)

// NewUseCase creates a new ResetDemo handler with all dependencies wired.
func NewUseCase(core seed.Core, flags *flagcheck.Checker, runs *rundb.Store, tracker *background.Tracker) *Handler {
	return NewHandler(core, flags, runs, tracker)
}

// RegisterAPI registers the HTTP endpoint for this use case.
func (h *Handler) RegisterAPI(router fiber.Router) {
	RegisterEndpoint(router, h)
}
