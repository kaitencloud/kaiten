package getdemostatus

import (
	"github.com/gofiber/fiber/v3"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/flagcheck"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/rundb"
)

// NewUseCase creates a new GetDemoStatus handler with all dependencies wired.
func NewUseCase(flags *flagcheck.Checker, runs *rundb.Store) *Handler {
	return NewHandler(flags, runs)
}

// RegisterAPI registers the HTTP endpoint for this use case.
func (h *Handler) RegisterAPI(router fiber.Router) {
	RegisterEndpoint(router, h)
}
