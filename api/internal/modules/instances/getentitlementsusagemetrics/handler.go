package getentitlementsusagemetrics

import (
	"context"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/dogfooding"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/services"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/infrastructure/db"
	entitlementUsageSchema "github.com/kaitencloud/kaiten/api/internal/modules/instances/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/currentuser"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage"
)

// Deps lists exactly what this handler needs, instead of the full
// services.Container.
type Deps struct {
	AIPolicy      aiusage.Policy
	UserProvider  currentuser.Provider
	Queries       *db.Queries
	UsageReporter services.UsageReporter
	// Combined lists the combined entitlements, which the instance reads as the
	// weighted sum of its sources' usage. Nil reads none.
	Combined catalogue.CombinedReader
}

type UseCase struct {
	deps       Deps
	repository *QueryRepository
}

func NewUseCase(deps Deps) *UseCase {
	repository := NewQueryRepository(deps.Queries, deps.AIPolicy)
	repository.combined = deps.Combined
	return &UseCase{deps: deps, repository: repository}
}

func (h *UseCase) Execute(ctx context.Context, instanceSlug string) ([]entitlementUsageSchema.EntitlementUsage, error) {
	user, err := h.deps.UserProvider.GetUser(ctx)
	if err != nil {
		return nil, err
	}
	ctx = h.deps.AIPolicy.Resolve(ctx, user.OrganizationID)
	return h.ExecuteWithinOperation(ctx, instanceSlug)
}

// ExecuteWithinOperation composes a parent operation using its already-resolved
// platform decision. It performs no provider evaluation while a transaction is held.
// It is the instance's own usage read, so it ticks one "entitlement values checked".
func (h *UseCase) ExecuteWithinOperation(ctx context.Context, instanceSlug string) ([]entitlementUsageSchema.EntitlementUsage, error) {
	user, err := h.deps.UserProvider.GetUser(ctx)
	if err != nil {
		return nil, err
	}

	h.deps.UsageReporter.TrackAsync(user.OrganizationID, dogfooding.EntitlementValuesCheckedEntitlementSlug)

	return h.ReadWithinOperation(ctx, instanceSlug)
}

// ReadWithinOperation is ExecuteWithinOperation without the count: the same
// computation, for a caller whose own read already is the check, such as a group's
// usage listing a combined member through the usage of the instance.
func (h *UseCase) ReadWithinOperation(ctx context.Context, instanceSlug string) ([]entitlementUsageSchema.EntitlementUsage, error) {
	user, err := h.deps.UserProvider.GetUser(ctx)
	if err != nil {
		return nil, err
	}

	ctx = h.deps.AIPolicy.ForOrganization(ctx, user.OrganizationID)

	return h.repository.GetEntitlementsUsageMetrics(ctx, instanceSlug, user.OrganizationID)
}
