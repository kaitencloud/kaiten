package getentitlementusagemetrics

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/database/pgtime"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/effectivelookup"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/period"
	entitlementvalue "github.com/kaitencloud/kaiten/api/internal/modules/entitlements/value"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/getentitlementsusagemetrics"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/infrastructure/db"
	entitlementUsageSchema "github.com/kaitencloud/kaiten/api/internal/modules/instances/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

type QueryRepository struct {
	policy     aiusage.Policy
	repository *db.Queries
	// combined is set by NewUseCase; nil reads no combined entitlement.
	combined catalogue.CombinedReader
}

func NewQueryRepository(repository *db.Queries, policies ...aiusage.Policy) *QueryRepository {
	policy := aiusage.Policy{}
	if len(policies) > 0 {
		policy = policies[0]
	}
	return &QueryRepository{
		policy:     policy,
		repository: repository,
	}
}

func (r *QueryRepository) GetEntitlementUsageMetrics(ctx context.Context, instanceSlug string, entitlementSlug string, organizationID uuid.UUID) (*entitlementUsageSchema.EntitlementUsage, error) {
	ctx = r.policy.ForOrganization(ctx, organizationID)

	if !r.policy.Enabled(ctx) {
		target, err := r.repository.GetEntitlementContextBySlug(ctx, db.GetEntitlementContextBySlugParams{OrganizationID: organizationID, InstanceSlug: instanceSlug, EntitlementSlug: entitlementSlug})
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return nil, err
		}
		if err == nil {
			if err := r.policy.RequireType(ctx, string(target.EntitlementType)); err != nil {
				return nil, err
			}
		}
	}
	done := effectivelookup.Time(ctx, effectivelookup.ReaderREST)
	result, err := r.repository.GetEntitlementUsageForInstanceOrDefault(ctx, db.GetEntitlementUsageForInstanceOrDefaultParams{
		ResourceKey:        nil,
		WithResourceCounts: true, // the entitlement's own read carries the resources block
		OrganizationID:     organizationID,
		InstanceSlug:       instanceSlug,
		EntitlementSlug:    entitlementSlug,
	})
	done()
	if err != nil {
		return nil, err
	}

	if result.InstanceID == nil {
		return nil, kaitenerrors.NotFoundf("GetEntitlementUsageMetrics.InstanceNotFound", "Instance with slug %q not found", instanceSlug)
	}
	if result.EntitlementID == nil {
		return nil, kaitenerrors.NotFoundf("GetEntitlementUsageMetrics.EntitlementNotFound", "Entitlement with slug %q not found", entitlementSlug)
	}
	if result.EntitlementType != nil {
		if err := r.policy.RequireType(ctx, string(*result.EntitlementType)); err != nil {
			return nil, err
		}
	}

	// A combined entitlement is granted to nobody: it reads as the sum of the
	// sources the instance is granted, when there is one.
	if result.UsageSource != nil && *result.UsageSource == db.EntitlementUsageSourceCOMBINEDUSAGE {
		return r.getCombined(ctx, *result.InstanceID, instanceSlug, entitlementSlug, organizationID)
	}

	if result.GrantedEntitlementID == nil {
		return nil, kaitenerrors.NotFoundf("GetEntitlementUsageMetrics.EntitlementNotAssigned", "Entitlement with slug %q is not assigned to the license used by instance %q", entitlementSlug, instanceSlug)
	}

	return UsageOf(result, nil)
}

// UsageOf is the usage a read of GetEntitlementUsageForInstanceOrDefault answers
// with, once the caller has checked that the instance and the entitlement exist
// and that the instance is granted it. With a resourceKey the row holds that
// resource's counter, and the answer names it; without one it is the
// entitlement's own, which for a RESOURCE entitlement is its highest counter and
// carries the resources block.
//
// The resource route's read in getentitlementresourceusage is this function too,
// so that the two reads cannot drift apart.
func UsageOf(result db.GetEntitlementUsageForInstanceOrDefaultRow, resourceKey *string) (*entitlementUsageSchema.EntitlementUsage, error) {
	// The limit is the instance's effective entitlement, whatever its type:
	// for the NUMBER family it is the cap the usage below is measured against,
	// for BOOLEAN and CONFIG it is the value itself.
	limit, err := entitlementUsageSchema.ParseEntitlementValue(result.EffectiveValue)
	if err != nil {
		return nil, err
	}

	var resolvedValue entitlementUsageSchema.EntitlementValue
	var currentPeriodStart, currentPeriodEnd *time.Time
	isNumberFamily := result.EntitlementType != nil &&
		(*result.EntitlementType == db.EntitlementTypeNUMBER || *result.EntitlementType == db.EntitlementTypeNUMBERAICREDIT)
	// closedWindow: the counter read belongs to a usage window that has closed,
	// so the value below is zero and nothing is at its limit.
	closedWindow := false

	if isNumberFamily {
		var stored *entitlementvalue.NumberUsageValue
		if result.UsageValue != nil {
			stored, err = entitlementvalue.ParseNumberUsageValue(result.UsageValue)
			if err != nil {
				return nil, kaitenerrors.Validation("GetEntitlementUsageMetrics.InvalidUsageValue", err.Error())
			}
		}

		usage := stored
		if usage == nil {
			usage = entitlementvalue.NewDefaultNumberUsageValue()
		}

		// Periodic usage windows: pure lazy read, no write. A stale
		// row is not mutated here -- it stays physically stored until the
		// next report rolls it over. now is folded into the same query
		// (GetEntitlementUsageForInstanceOrDefault) rather than a separate
		// GetDatabaseNow round trip.
		if result.ResetPeriod != nil {
			var storedPeriodStart *time.Time
			if result.PeriodStart.Valid {
				storedPeriodStart = ptr.To(result.PeriodStart.Time.UTC())
			}
			basis := period.NewBasis(result.StartLicenseDate.Time.UTC(), result.BillingStatus,
				pgtime.PgTimeStampToTimePtr(result.BillingAnchorAt), pgtime.PgTimeStampToTimePtr(result.LiveEndedAt))
			window, _, err := period.ResolveCurrentOn(result.Now.Time.UTC(), storedPeriodStart, period.ResetPeriod(*result.ResetPeriod), period.ResetAnchor(*result.ResetAnchor), basis)
			if err != nil {
				return nil, err
			}
			usage = entitlementvalue.ResolveCurrentWindowUsage(stored, storedPeriodStart, window)
			currentPeriodStart, currentPeriodEnd = &window.Start, &window.End
			closedWindow = storedPeriodStart == nil || !storedPeriodStart.Equal(window.Start)
		}

		resolvedValue = entitlementUsageSchema.EntitlementValue{
			Number: &entitlementUsageSchema.NumberEntitlementValue{
				Type:       "number",
				Value:      usage.Value,
				EventCount: usage.EventCount,
			},
		}
	} else {
		if limit == nil {
			return nil, kaitenerrors.Validation("GetEntitlementUsageMetrics.MissingLicenseValue", "license entitlement carries no value")
		}
		resolvedValue = *limit
	}

	licenseSlug := ""
	if result.LicenseSlug != nil {
		licenseSlug = *result.LicenseSlug
	}

	provenance, err := entitlementUsageSchema.ParseProvenance(result.Provenance)
	if err != nil {
		return nil, err
	}
	var reserved *string
	if result.EntitlementType != nil && *result.EntitlementType == db.EntitlementTypeNUMBERAICREDIT {
		text := decimal.NewFromBigInt(result.Reserved.Int, result.Reserved.Exp).String()
		reserved = &text
	}
	var resources *entitlementUsageSchema.UsageResources
	if resourceKey == nil && result.LimitScope != nil && *result.LimitScope == db.EntitlementLimitScopeRESOURCE {
		resources = entitlementUsageSchema.NewUsageResources(result.ResourceCount, result.ResourcesAtLimit, closedWindow)
	}
	return &entitlementUsageSchema.EntitlementUsage{
		Reserved:                       reserved,
		EntitlementID:                  *result.EntitlementID,
		EntitlementSlug:                *result.EntitlementSlug,
		LicenseID:                      *result.LicenseID,
		LicenseSlug:                    licenseSlug,
		Value:                          resolvedValue,
		Limit:                          limit,
		CurrentPeriodStart:             currentPeriodStart,
		CurrentPeriodEnd:               currentPeriodEnd,
		LimitCapExceededOveragePercent: result.EffectiveOveragePercent,
		Source:                         sourceOf(result.Source, result.LicenseEntitlementID),
		Provenance:                     provenance,
		ResourceKey:                    resourceKey,
		Resources:                      resources,
	}, nil
}

// getCombined reads a combined entitlement for an instance, as the instance's
// usage list does: the weighted sum of the sources it is granted, which is
// nothing -- the 404 of an entitlement the instance is not assigned -- when it
// is granted none.
func (r *QueryRepository) getCombined(ctx context.Context, instanceID uuid.UUID, instanceSlug, entitlementSlug string, organizationID uuid.UUID) (*entitlementUsageSchema.EntitlementUsage, error) {
	if r.combined != nil {
		done := effectivelookup.Time(ctx, effectivelookup.ReaderREST)
		rows, err := r.repository.GetEntitlementsUsageForInstanceWithFallback(ctx, db.GetEntitlementsUsageForInstanceWithFallbackParams{
			HideAi:         !r.policy.Enabled(ctx),
			OrganizationID: organizationID,
			InstanceID:     instanceID,
		})
		done()
		if err != nil {
			return nil, err
		}
		usages, err := getentitlementsusagemetrics.MapUsageRows(rows)
		if err != nil {
			return nil, err
		}
		definitions, err := r.combined.Combined(ctx, organizationID)
		if err != nil {
			return nil, err
		}
		usages, err = getentitlementsusagemetrics.WithCombined(usages, definitions)
		if err != nil {
			return nil, err
		}
		for _, usage := range usages {
			if usage.EntitlementSlug == entitlementSlug {
				return &usage, nil
			}
		}
	}

	return nil, kaitenerrors.NotFoundf("GetEntitlementUsageMetrics.EntitlementNotAssigned",
		"Entitlement with slug %q is not assigned to the license used by instance %q: none of its sources is", entitlementSlug, instanceSlug)
}

// sourceOf is the view's source of a row the fallback read found in it, else
// the licence's (§7.5).
func sourceOf(source *string, licenseEntitlementID *uuid.UUID) string {
	if source != nil {
		return *source
	}
	return entitlementUsageSchema.SourceOf(licenseEntitlementID)
}
