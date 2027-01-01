// Package demo wires the SaaS demo sandbox experience: exposing whether the
// caller's organization is a demo instance, and letting it self-service seed
// (or reseed) its demo data.
//
// Every domain write goes through Core: a reset authenticated as the caller, a seed
// (and the removal of what an unfinished one left) as the Ops Team service
// account the caller creates first — this module
// owns no domain data of its own beyond run-tracking state (internal/
// infrastructure/rundb). kaiten remains the source of truth for customers,
// licenses, instances, and entitlements.
package demo

import (
	"context"

	"github.com/gofiber/fiber/v3"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/background"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/rundb"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/demolicense"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/demorun"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/getdemostatus"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/resetdemo"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/seed"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/seeddemo"
)

type UseCases struct {
	GetDemoStatus *getdemostatus.Handler
	SeedDemo      *seeddemo.Handler
	ResetDemo     *resetdemo.Handler

	// tracker follows every seeddemo/resetdemo background run started
	// through this instance of UseCases, so Shutdown can wait for them.
	tracker *background.Tracker
}

// NewUseCases wires the shared demo workflows to their Core operations. license
// is nil where this deployment names no demo licence: none is ever moved then.
func NewUseCases(core seed.Core, flags demorun.Flags, runs *rundb.Store, license *demolicense.Keeper) *UseCases {
	tracker := background.NewTracker()
	return &UseCases{
		GetDemoStatus: getdemostatus.NewUseCase(core, flags, runs, license),
		SeedDemo:      seeddemo.NewUseCase(core, flags, runs, license, tracker),
		ResetDemo:     resetdemo.NewUseCase(core, flags, runs, license, tracker),
		tracker:       tracker,
	}
}

// RegisterAPI registers all HTTP endpoints for the demo module on the
// authenticated API router group.
func (uc *UseCases) RegisterAPI(router fiber.Router) {
	uc.GetDemoStatus.RegisterAPI(router)
	uc.SeedDemo.RegisterAPI(router)
	uc.ResetDemo.RegisterAPI(router)
}

// Shutdown waits for every in-flight seed/reset run started by this module
// to finish, or for ctx to be done, whichever comes first. The server
// calls this during its own shutdown so a crash or forced restart isn't
// the only way these background runs ever stop — see seeddemo/resetdemo's
// handler comments and rundb.DefaultLeaseTTL for one that is cut short.
func (uc *UseCases) Shutdown(ctx context.Context) error {
	return uc.tracker.Wait(ctx)
}
