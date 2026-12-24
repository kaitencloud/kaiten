package getdemostatus

import (
	"github.com/gofiber/fiber/v3"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/rundb"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/demorun"
)

// NewUseCase creates a new GetDemoStatus handler with all dependencies wired.
func NewUseCase(flags demorun.Flags, runs *rundb.Store) *Handler {
	return NewHandler(flags, runs)
}

// RegisterAPI registers the HTTP endpoint for this use case.
func (h *Handler) RegisterAPI(router fiber.Router) {
	RegisterEndpoint(router, h)
}
