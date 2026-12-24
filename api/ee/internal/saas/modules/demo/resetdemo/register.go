package resetdemo

import (
	"github.com/gofiber/fiber/v3"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/background"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/rundb"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/demolicense"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/demorun"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/seed"
)

// NewUseCase creates a new ResetDemo handler with all dependencies wired.
func NewUseCase(core seed.Core, flags demorun.Flags, runs *rundb.Store, license *demolicense.Keeper, tracker *background.Tracker) *Handler {
	return NewHandler(core, flags, runs, license, tracker)
}

// RegisterAPI registers the HTTP endpoint for this use case.
func (h *Handler) RegisterAPI(router fiber.Router) {
	RegisterEndpoint(router, h)
}
