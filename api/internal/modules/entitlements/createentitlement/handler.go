package createentitlement

import (
	"context"
	"errors"
	"slices"
	"strings"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/dogfooding"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/outbox"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/services"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/uow"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/combined"
	entitlementEvents "github.com/kaitencloud/kaiten/api/internal/modules/entitlements/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/period"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/currentuser"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
	"github.com/kaitencloud/kaiten/api/internal/shared/slugutil"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// operation names the error codes this use case answers with.
const operation = "CreateEntitlement"

// Deps lists exactly what this handler needs, instead of the full
// services.Container.
type Deps struct {
	AIPolicy      aiusage.Policy
	UserProvider  currentuser.Provider
	UsageReporter services.UsageReporter
	Uof           *uow.UnitOfWork
}

type UseCase struct {
	deps   Deps
	repo   *CommandRepository
	outbox *outbox.ScopedRepository
}

func NewUseCase(deps Deps) *UseCase {
	return &UseCase{
		deps:   deps,
		repo:   NewCommandRepository(deps.Uof),
		outbox: outbox.NewScopedRepository(deps.Uof),
	}
}

// Execute validates and resolves the entitlement's fields, enforces the
// creation entitlement, and persists the entitlement, as one flow:
// dogfooding.EnforceAndPersist skips persistence entirely if the
// organization is over its limit, and compensates with a Decrement call if
// persistence -- including its slug-conflict retries -- fails after usage
// was already incremented.
func (h *UseCase) Execute(ctx context.Context, request *Command) (*schema.Entitlement, error) {
	user, err := h.deps.UserProvider.GetUser(ctx)
	if err != nil {
		return nil, err
	}
	ctx = h.deps.AIPolicy.Resolve(ctx, user.OrganizationID)

	if err := h.deps.AIPolicy.RequireType(ctx, string(request.Type)); err != nil {
		return nil, err
	}

	resolvedAggregationMethod := request.AggregationMethod
	if schema.IsNumberFamily(request.Type) {
		if resolvedAggregationMethod == nil {
			resolvedAggregationMethod = ptr.To(schema.Sum)
		}
	} else {
		resolvedAggregationMethod = nil
	}

	if err := schema.ValidateAICreditAggregation(request.Type, resolvedAggregationMethod); err != nil {
		return nil, kaitenerrors.UnprocessableEntity("CreateEntitlement.AiCreditPoolRequiresSum", err.Error())
	}

	// Absent is INSTANCE, which is also what the column holds for a type that
	// has no scope: the API never says so for BOOLEAN and CONFIG. A credit pool and
	// a combined entitlement are INSTANCE only, and each is refused with a 422 of its
	// own, not the 400 of a value the type cannot carry: RESOURCE is a valid scope for
	// a NUMBER, it is what the entitlement is that refuses it.
	resolvedLimitScope := schema.LimitScopeInstance
	switch err := schema.ValidateLimitScope(request.Type, request.UsageSource, request.LimitScope); {
	case errors.Is(err, schema.ErrAICreditPoolLimitScope):
		return nil, kaitenerrors.UnprocessableEntity("CreateEntitlement.AiCreditPoolRequiresInstanceScope", err.Error())
	case errors.Is(err, schema.ErrCombinedLimitScope):
		return nil, kaitenerrors.UnprocessableEntity("CreateEntitlement.CombinedLimitScopeMustBeInstance", err.Error())
	case err != nil:
		return nil, kaitenerrors.Validation("CreateEntitlement.InvalidLimitScope", err.Error())
	}
	if request.LimitScope != nil {
		resolvedLimitScope = *request.LimitScope
	}

	if err := schema.ValidateTypeConfiguration(request.Type, resolvedAggregationMethod); err != nil {
		return nil, kaitenerrors.Validation("CreateEntitlement.InvalidTypeConfiguration", err.Error())
	}

	resolvedUsageSource, combinedSources, err := resolveUsageSource(request, resolvedAggregationMethod)
	if err != nil {
		return nil, err
	}

	if err := schema.ValidateUnitsConfiguration(
		request.Type,
		request.UnitSingular, request.UnitPlural,
		request.SaleUnitSingular, request.SaleUnitPlural, request.SaleUnitFactor,
	); err != nil {
		return nil, kaitenerrors.Validation("CreateEntitlement.InvalidUnitsConfiguration", err.Error())
	}

	if err := schema.ValidateWarningThresholdConfiguration(
		request.Type, request.WarningThresholdPercent,
	); err != nil {
		return nil, kaitenerrors.Validation("CreateEntitlement.InvalidEnforcementPolicyConfiguration", err.Error())
	}

	// Default anchor when enabling a reset period without specifying one.
	resolvedResetAnchor := request.ResetAnchor
	if request.ResetPeriod != nil && resolvedResetAnchor == nil {
		calendar := period.Calendar
		resolvedResetAnchor = &calendar
	}
	if err := schema.ValidateResetConfiguration(
		request.Type, resolvedAggregationMethod, request.ResetPeriod, resolvedResetAnchor,
	); errors.Is(err, schema.ErrBillingPeriodCadence) {
		return nil, kaitenerrors.UnprocessableEntity("CreateEntitlement.InvalidResetAnchor", err.Error())
	} else if err != nil {
		return nil, kaitenerrors.Validation("CreateEntitlement.InvalidResetConfiguration", err.Error())
	}

	if request.Icon != nil {
		if err := schema.ValidateIcon(*request.Icon); err != nil {
			return nil, kaitenerrors.Validation("CreateEntitlement.InvalidIcon", err.Error())
		}
	}

	if request.Slug != nil {
		if _, err := slugutil.New(*request.Slug); err != nil {
			return nil, kaitenerrors.Validation("CreateEntitlement.InvalidSlug", slugutil.InvalidReason(*request.Slug))
		}
	}

	// Absent means not user facing: exposing an entitlement publicly is opt-in.
	resolvedUserFacing := false
	if request.UserFacing != nil {
		resolvedUserFacing = *request.UserFacing
	}

	// Absent display order sorts first (0), matching the column default.
	var resolvedDisplayOrder int32
	if request.DisplayOrder != nil {
		resolvedDisplayOrder = *request.DisplayOrder
	}

	// Absent warning threshold disables the early-warning signal (0), matching the
	// column default and preserving pre-existing behavior.
	var resolvedWarningThresholdPercent int32
	if request.WarningThresholdPercent != nil {
		resolvedWarningThresholdPercent = *request.WarningThresholdPercent
	}

	input := CreateEntitlementInput{
		Name:                    request.Name,
		Description:             request.Description,
		Type:                    request.Type,
		AggregationMethod:       resolvedAggregationMethod,
		LimitScope:              resolvedLimitScope,
		Icon:                    request.Icon,
		UnitSingular:            request.UnitSingular,
		UnitPlural:              request.UnitPlural,
		SaleUnitSingular:        request.SaleUnitSingular,
		SaleUnitPlural:          request.SaleUnitPlural,
		SaleUnitFactor:          request.SaleUnitFactor,
		UserFacing:              resolvedUserFacing,
		DisplayOrder:            resolvedDisplayOrder,
		WarningThresholdPercent: resolvedWarningThresholdPercent,
		ResetPeriod:             request.ResetPeriod,
		ResetAnchor:             resolvedResetAnchor,
		UsageSource:             resolvedUsageSource,
		Sources:                 combinedSources,
	}

	return dogfooding.EnforceAndPersist(ctx, h.deps.UsageReporter, user.OrganizationID, dogfooding.EntitlementEntitlementSlug,
		"CreateEntitlement.EntitlementLimitReached", "Entitlement creation limit reached for this organization", nil,
		func(ctx context.Context) (*schema.Entitlement, error) {
			attempt := func(slug string) (*schema.Entitlement, error) {
				input.Slug = slug
				return h.persistEntitlement(ctx, user.OrganizationID, input, request.GroupSlugs)
			}

			if request.Slug != nil {
				return attempt(*request.Slug)
			}

			// No caller-supplied slug: derive one from the name, retrying with
			// a freshly generated slug whenever the database detects a
			// conflict on it -- slugutil.GenerateUnique's random suffix
			// makes a collision unlikely but not impossible.
			return slugutil.Retry(
				slugutil.DefaultMaxAttempts,
				func() (string, error) { return slugutil.GenerateUnique(request.Name) },
				attempt,
			)
		})
}

func (h *UseCase) persistEntitlement(ctx context.Context, orgID uuid.UUID, input CreateEntitlementInput, groupSlugs []string) (*schema.Entitlement, error) {
	var entitlement *schema.Entitlement

	err := h.deps.Uof.Transact(ctx, func(ctx context.Context) error {
		// A combined entitlement takes the window its sources share, read under
		// their lock; a caller that names one names that one.
		var resolved *combined.Resolved
		if input.UsageSource != nil && *input.UsageSource == schema.CombinedUsage {
			var err error
			if resolved, err = combined.Resolve(ctx, h.repo.q(ctx), h.deps.AIPolicy, orgID, operation, input.Sources, nil); err != nil {
				return err
			}
			if err := resolved.CheckWindow(operation, input.ResetPeriod, input.ResetAnchor); err != nil {
				return err
			}
			input.ResetPeriod, input.ResetAnchor = resolved.ResetPeriod, resolved.ResetAnchor
		}

		createdEntitlement, err := h.repo.CreateEntitlement(ctx, input, orgID)
		if err != nil {
			return err
		}
		if resolved != nil {
			if err := h.repo.AddSources(ctx, orgID, createdEntitlement.ID, resolved.Sources); err != nil {
				return err
			}
		}

		for _, groupSlug := range normalizeGroupSlugs(groupSlugs) {
			if err := h.repo.AddEntitlementToGroup(ctx, groupSlug, createdEntitlement.Slug, orgID); err != nil {
				return err
			}
		}

		entitlement, err = h.repo.GetEntitlement(ctx, createdEntitlement.Slug, orgID)
		if err != nil {
			return err
		}

		event := outbox.NewOutboxMessage(
			orgID,
			entitlementEvents.EntitlementCreated.Name,
			entitlementEvents.EntitlementCreated.Type,
			entitlement,
			nil,
		)

		return h.outbox.CreateOutboxEvent(ctx, event)
	})
	if err != nil {
		return nil, err
	}

	return entitlement, nil
}

// resolveUsageSource settles where the usage of the new entitlement comes from,
// and checks what that asks of the request: a NUMBER-family entitlement is
// calculated unless it says combined, BOOLEAN and CONFIG have no usage to say
// the source of. A combined entitlement is a SUM, shows no warning, and names
// its sources; any other refuses sources. What the sources are is checked in
// the transaction, under their lock.
func resolveUsageSource(request *Command, aggregationMethod *schema.AggregationMethod) (*schema.UsageSource, []schema.ParsedSource, error) {
	if err := schema.ValidateUsageSourceConfiguration(request.Type, request.UsageSource); err != nil {
		return nil, nil, kaitenerrors.Validation(operation+".InvalidUsageSourceConfiguration", err.Error())
	}

	var usageSource *schema.UsageSource
	if schema.IsNumberFamily(request.Type) {
		usageSource = ptr.To(schema.CalculatedUsage)
		if request.UsageSource != nil {
			usageSource = request.UsageSource
		}
	}

	if usageSource == nil || *usageSource != schema.CombinedUsage {
		if len(request.Sources) > 0 {
			return nil, nil, kaitenerrors.UnprocessableEntity(operation+".SourcesNotAllowed",
				"sources are only allowed when usageSource is COMBINED_USAGE")
		}
		return usageSource, nil, nil
	}

	if aggregationMethod == nil || *aggregationMethod != schema.Sum {
		return nil, nil, kaitenerrors.UnprocessableEntity(operation+".CombinedAggregationMustBeSum",
			"a combined entitlement is always aggregated by SUM: omit aggregationMethod or send SUM")
	}
	if err := combined.RefuseWarningThreshold(operation, request.WarningThresholdPercent); err != nil {
		return nil, nil, err
	}
	sources, err := combined.Parse(operation, request.Sources)
	if err != nil {
		return nil, nil, err
	}

	return usageSource, sources, nil
}

func normalizeGroupSlugs(groupSlugs []string) []string {
	if len(groupSlugs) == 0 {
		return nil
	}

	normalized := make([]string, 0, len(groupSlugs))
	seen := make(map[string]struct{}, len(groupSlugs))

	for _, groupSlug := range groupSlugs {
		trimmed := strings.TrimSpace(groupSlug)
		if trimmed == "" {
			continue
		}
		if _, exists := seen[trimmed]; exists {
			continue
		}

		seen[trimmed] = struct{}{}
		normalized = append(normalized, trimmed)
	}

	slices.Sort(normalized)

	return normalized
}
