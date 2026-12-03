package updateentitlement

import (
	"context"
	"errors"
	"slices"
	"strings"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/outbox"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/uow"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/combined"
	entitlementEvents "github.com/kaitencloud/kaiten/api/internal/modules/entitlements/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/licenseview"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/period"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/currentuser"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// operation names the error codes this use case answers with.
const operation = "UpdateEntitlement"

// Deps lists exactly what this handler needs, instead of the full
// services.Container.
type Deps struct {
	AIPolicy     aiusage.Policy
	UserProvider currentuser.Provider
	Uof          *uow.UnitOfWork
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

func (h *UseCase) Execute(ctx context.Context, command *Command, slug string) error {
	user, err := h.deps.UserProvider.GetUser(ctx)
	if err != nil {
		return err
	}
	ctx = h.deps.AIPolicy.Resolve(ctx, user.OrganizationID)

	if command.Type != nil {
		if err := h.deps.AIPolicy.RequireType(ctx, string(*command.Type)); err != nil {
			return err
		}
	}

	err = h.deps.Uof.Transact(ctx, func(ctx context.Context) error {
		if err := licenseview.RequireOperationalLocked(ctx, h.deps.Uof.DBTX(ctx), h.deps.AIPolicy, user.OrganizationID, slug); err != nil {
			return err
		}
		currentEntitlement, err := h.repo.GetEntitlement(ctx, slug, user.OrganizationID)
		if err != nil {
			return err
		}

		if currentEntitlement.Type != nil {
			if err := h.deps.AIPolicy.RequireType(ctx, string(*currentEntitlement.Type)); err != nil {
				return err
			}
		}

		if command.Type != nil && currentEntitlement.Type != nil && *command.Type != *currentEntitlement.Type {
			return kaitenerrors.Validation("UpdateEntitlement.ImmutableType", "type is immutable and cannot be changed after creation")
		}
		if currentEntitlement.Type != nil {
			aggregation := currentEntitlement.AggregationMethod
			if command.AggregationMethod != nil {
				aggregation = command.AggregationMethod
			}
			if err := schema.ValidateAICreditAggregation(*currentEntitlement.Type, aggregation); err != nil {
				return kaitenerrors.UnprocessableEntity("UpdateEntitlement.AiCreditPoolRequiresSum", err.Error())
			}
		}
		if command.AggregationMethod != nil {
			if currentEntitlement.AggregationMethod == nil || *command.AggregationMethod != *currentEntitlement.AggregationMethod {
				return kaitenerrors.Validation("UpdateEntitlement.ImmutableAggregationMethod", "aggregationMethod is immutable and cannot be changed after creation")
			}
		}
		// usageSource and limitScope are both immutable: that is what keeps a combined
		// entitlement from counting per resource, and a per-resource one from becoming
		// combined (the database refuses the pair too). That none of a combined
		// entitlement's sources counts per resource is checked each time the sources are
		// written, by combined.Resolve.
		if command.UsageSource != nil {
			if currentEntitlement.UsageSource == nil || *command.UsageSource != *currentEntitlement.UsageSource {
				return kaitenerrors.Validation("UpdateEntitlement.ImmutableUsageSource", "usageSource is immutable and cannot be changed after creation")
			}
		}
		// Immutable like the type: absent is accepted, as for Type. BOOLEAN and
		// CONFIG carry none, so naming one there is a scope on a type that has no
		// counter, not a change.
		if command.LimitScope != nil {
			if currentEntitlement.LimitScope == nil {
				return kaitenerrors.Validation("UpdateEntitlement.InvalidLimitScope", "limitScope is only allowed when type is NUMBER or NUMBER_AI_CREDIT")
			}
			if *command.LimitScope != *currentEntitlement.LimitScope {
				return kaitenerrors.Validation("UpdateEntitlement.ImmutableLimitScope", "limitScope is immutable and cannot be changed after creation")
			}
		}
		// A combined entitlement's window is not its own to hold: it is derived
		// from its sources every time they are written (see below), so the
		// one-way door of the calculated one does not apply to it.
		combinedEntitlement := currentEntitlement.UsageSource != nil && *currentEntitlement.UsageSource == schema.CombinedUsage
		// Unlike Type/AggregationMethod above, reset_period/reset_anchor are
		// optional even for NUMBER entitlements (nil = lifetime counter), so an
		// omitted field can't be caught by a "required field" validation the
		// way a missing aggregationMethod is. Once configured (current != nil),
		// this PUT must echo back the exact same value -- omitting it is an
		// attempted removal, not a reset to null, and is rejected the same as
		// an attempted change. Before configured, any value (including nil, to
		// stay lifetime) is allowed.
		if currentEntitlement.ResetPeriod != nil && !combinedEntitlement {
			if command.ResetPeriod == nil || *command.ResetPeriod != *currentEntitlement.ResetPeriod {
				return kaitenerrors.Validation("UpdateEntitlement.ImmutableResetPeriod", "resetPeriod is immutable once configured and cannot be changed or removed")
			}
		}
		if currentEntitlement.ResetAnchor != nil && !combinedEntitlement {
			if command.ResetAnchor == nil || *command.ResetAnchor != *currentEntitlement.ResetAnchor {
				return kaitenerrors.Validation("UpdateEntitlement.ImmutableResetAnchor", "resetAnchor is immutable once configured and cannot be changed or removed")
			}
		}

		currentType := schema.Boolean
		if currentEntitlement.Type != nil {
			currentType = *currentEntitlement.Type
		}
		if err := schema.ValidateTypeConfiguration(currentType, currentEntitlement.AggregationMethod); err != nil {
			return kaitenerrors.Validation("UpdateEntitlement.InvalidTypeConfiguration", err.Error())
		}

		if command.Icon != nil {
			if err := schema.ValidateIcon(*command.Icon); err != nil {
				return kaitenerrors.Validation("UpdateEntitlement.InvalidIcon", err.Error())
			}
		}

		if err := schema.ValidateUnitsConfiguration(
			currentType,
			command.UnitSingular, command.UnitPlural,
			command.SaleUnitSingular, command.SaleUnitPlural, command.SaleUnitFactor,
		); err != nil {
			return kaitenerrors.Validation("UpdateEntitlement.InvalidUnitsConfiguration", err.Error())
		}

		if err := schema.ValidateWarningThresholdConfiguration(
			currentType, command.WarningThresholdPercent,
		); err != nil {
			return kaitenerrors.Validation("UpdateEntitlement.InvalidEnforcementPolicyConfiguration", err.Error())
		}

		// Default anchor when enabling a reset period without specifying one.
		// When reset_period is already configured, the immutability check above
		// already guarantees command.ResetAnchor equals the stored value, so
		// this is a no-op in that case.
		resolvedResetAnchor := command.ResetAnchor
		if command.ResetPeriod != nil && resolvedResetAnchor == nil {
			calendar := period.Calendar
			resolvedResetAnchor = &calendar
		}
		if err := schema.ValidateResetConfiguration(
			currentType, currentEntitlement.AggregationMethod, command.ResetPeriod, resolvedResetAnchor,
		); errors.Is(err, schema.ErrBillingPeriodCadence) {
			return kaitenerrors.UnprocessableEntity("UpdateEntitlement.InvalidResetAnchor", err.Error())
		} else if err != nil {
			return kaitenerrors.Validation("UpdateEntitlement.InvalidResetConfiguration", err.Error())
		}

		resolvedSources, err := h.checkSources(ctx, command, currentEntitlement, combinedEntitlement, resolvedResetAnchor, user.OrganizationID)
		if err != nil {
			return err
		}

		// PUT is full-replace: an absent userFacing means not user facing.
		resolvedUserFacing := false
		if command.UserFacing != nil {
			resolvedUserFacing = *command.UserFacing
		}

		// PUT is full-replace: an absent display order resets it to 0.
		var resolvedDisplayOrder int32
		if command.DisplayOrder != nil {
			resolvedDisplayOrder = *command.DisplayOrder
		}

		// PUT is full-replace: an absent warning threshold resets it to 0 (disabled).
		var resolvedWarningThresholdPercent int32
		if command.WarningThresholdPercent != nil {
			resolvedWarningThresholdPercent = *command.WarningThresholdPercent
		}

		_, err = h.repo.UpdateEntitlement(ctx, UpdateEntitlementInput{
			Name:                    command.Name,
			Description:             command.Description,
			Type:                    currentType,
			Icon:                    command.Icon,
			UnitSingular:            command.UnitSingular,
			UnitPlural:              command.UnitPlural,
			SaleUnitSingular:        command.SaleUnitSingular,
			SaleUnitPlural:          command.SaleUnitPlural,
			SaleUnitFactor:          command.SaleUnitFactor,
			UserFacing:              resolvedUserFacing,
			DisplayOrder:            resolvedDisplayOrder,
			WarningThresholdPercent: resolvedWarningThresholdPercent,
			ResetPeriod:             command.ResetPeriod,
			ResetAnchor:             resolvedResetAnchor,
		}, slug, user.OrganizationID)
		if err != nil {
			return err
		}
		if resolvedSources != nil {
			if err := h.repo.ReplaceSources(ctx, user.OrganizationID, currentEntitlement.ID, resolvedSources); err != nil {
				return err
			}
		}

		if command.GroupSlugs != nil {
			targetGroupSlugs := normalizeGroupSlugs(command.GroupSlugs)
			currentGroupSlugs := make([]string, 0, len(currentEntitlement.EntitlementGroups))

			for _, group := range currentEntitlement.EntitlementGroups {
				if group == nil {
					continue
				}
				currentGroupSlugs = append(currentGroupSlugs, group.Slug)
			}

			currentGroupSlugs = normalizeGroupSlugs(currentGroupSlugs)

			for _, groupSlug := range targetGroupSlugs {
				if slices.Contains(currentGroupSlugs, groupSlug) {
					continue
				}
				if err := h.repo.AddEntitlementToGroup(ctx, groupSlug, slug, user.OrganizationID); err != nil {
					return err
				}
			}

			for _, groupSlug := range currentGroupSlugs {
				if slices.Contains(targetGroupSlugs, groupSlug) {
					continue
				}
				if err := h.repo.RemoveEntitlementFromGroup(ctx, groupSlug, slug, user.OrganizationID); err != nil {
					return err
				}
			}
		}

		updatedEntitlement, err := h.repo.GetEntitlement(ctx, slug, user.OrganizationID)
		if err != nil {
			return err
		}

		event := outbox.NewOutboxMessage(
			user.OrganizationID,
			entitlementEvents.EntitlementUpdated.Name,
			entitlementEvents.EntitlementUpdated.Type,
			updatedEntitlement,
			nil,
		)

		return h.outbox.CreateOutboxEvent(ctx, event)
	})
	if err != nil {
		return err
	}

	return nil
}

// checkSources is what a PUT asks of the sources. A combined entitlement names
// them again, as a whole, and what they are is read under their lock: the
// resolved sources, with the window they share, are what the write replaces
// them with. Any other entitlement names none, and cannot adopt a reset period
// while a combined entitlement sums it, which would break the window that one
// shares.
func (h *UseCase) checkSources(
	ctx context.Context, command *Command, current *schema.Entitlement, combinedEntitlement bool,
	resetAnchor *period.ResetAnchor, organizationID uuid.UUID,
) (*combined.Resolved, error) {
	if !combinedEntitlement {
		if len(command.Sources) > 0 {
			return nil, kaitenerrors.UnprocessableEntity(operation+".SourcesNotAllowed",
				"sources are only allowed when usageSource is COMBINED_USAGE")
		}
		if command.ResetPeriod == nil || current.ResetPeriod != nil {
			return nil, nil
		}
		combinedOf, err := h.repo.CombinedOf(ctx, organizationID, current.Slug)
		if err != nil {
			return nil, err
		}
		if len(combinedOf) > 0 {
			return nil, kaitenerrors.UnprocessableEntityf(operation+".SourceWindowLocked",
				"entitlement %q is a source of %s, whose sources share one window: remove it from them before giving it a reset period",
				current.Slug, strings.Join(combinedOf, ", "))
		}
		return nil, nil
	}

	if err := combined.RefuseWarningThreshold(operation, command.WarningThresholdPercent); err != nil {
		return nil, err
	}
	sources, err := combined.Parse(operation, command.Sources)
	if err != nil {
		return nil, err
	}
	resolved, err := combined.Resolve(ctx, h.repo.q(ctx), h.deps.AIPolicy, organizationID, operation, sources, current.Sources)
	if err != nil {
		return nil, err
	}

	if err := resolved.CheckWindow(operation, command.ResetPeriod, resetAnchor); err != nil {
		return nil, err
	}

	return resolved, nil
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
