package resetdemo

import (
	"github.com/gofiber/fiber/v3"
	sdk "github.com/kaitencloud/sdk-go"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/background"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/flagcheck"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/rundb"
)

// NewUseCase creates a new ResetDemo handler with all dependencies wired.
func NewUseCase(kaitenClient *sdk.Client, flags *flagcheck.Checker, runs *rundb.Store, tracker *background.Tracker) *Handler {
	return NewHandler(kaitenClient, flags, runs, tracker)
}

// RegisterAPI registers the HTTP endpoint for this use case.
func (h *Handler) RegisterAPI(router fiber.Router) {
	RegisterEndpoint(router, h)
}
