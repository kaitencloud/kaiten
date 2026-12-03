package getentitlementsusagemetrics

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

func (r *QueryRepository) GetEntitlementsUsageMetrics(ctx context.Context, instanceSlug string, organizationID uuid.UUID) ([]entitlementUsageSchema.EntitlementUsage, error) {
	ctx = r.policy.ForOrganization(ctx, organizationID)

	instanceID, err := r.resolveInstanceSlug(ctx, instanceSlug, organizationID)
	if err != nil {
		return nil, err
	}

	done := effectivelookup.Time(ctx, effectivelookup.ReaderREST)
	defer done()
	entitlements, err := r.repository.GetEntitlementsUsageForInstanceWithFallback(ctx, db.GetEntitlementsUsageForInstanceWithFallbackParams{
		HideAi:         !r.policy.Enabled(ctx),
		OrganizationID: organizationID,
		InstanceID:     instanceID,
	})
	if err != nil {
		return nil, err
	}

	usages, err := MapUsageRows(entitlements)
	if err != nil || r.combined == nil {
		return usages, err
	}

	definitions, err := r.combined.Combined(ctx, organizationID)
	if err != nil {
		return nil, err
	}

	return WithCombined(usages, definitions)
}

// MapUsageRows converts fallback-query rows into wire EntitlementUsage values:
// NUMBER-family entitlements get their usage (zero-defaulted when nothing was
// reported yet, and lazily windowed when a periodic reset is configured --
// see entitlementvalue.ResolveCurrentWindowUsage), other types carry the
// license value. Shared with the GraphQL Instance.entitlementUsage loader so
// both surfaces stay identical. now (database time) is read off
// rows[0].Now rather than a separate GetDatabaseNow round trip -- every row
// in one query execution already carries the same value, folded in by
// GetEntitlementsUsageForInstanceWithFallback itself.
func MapUsageRows(rows []db.GetEntitlementsUsageForInstanceWithFallbackRow) ([]entitlementUsageSchema.EntitlementUsage, error) {
	result := make([]entitlementUsageSchema.EntitlementUsage, 0, len(rows))
	if len(rows) == 0 {
		return result, nil
	}
	now := rows[0].Now.Time.UTC()

	for _, e := range rows {
		// The limit is the instance's effective entitlement, whatever its type:
		// for the NUMBER family it is the cap the usage below is measured
		// against, for BOOLEAN and CONFIG it is the value itself.
		limit, err := entitlementUsageSchema.ParseEntitlementValue(e.EffectiveValue)
		if err != nil {
			return nil, err
		}

		var resolvedValue entitlementUsageSchema.EntitlementValue
		var currentPeriodStart, currentPeriodEnd *time.Time
		// closedWindow: the counter read belongs to a usage window that has
		// closed, so the value is zero and nothing is at its limit.
		closedWindow := false

		if e.EntitlementType == db.EntitlementTypeNUMBER || e.EntitlementType == db.EntitlementTypeNUMBERAICREDIT {
			var stored *entitlementvalue.NumberUsageValue
			if e.UsageValue != nil {
				stored, err = entitlementvalue.ParseNumberUsageValue(e.UsageValue)
				if err != nil {
					return nil, kaitenerrors.Validation("GetEntitlementsUsageMetrics.InvalidUsageValue", err.Error())
				}
			}

			usage := stored
			if usage == nil {
				usage = entitlementvalue.NewDefaultNumberUsageValue()
			}

			if e.ResetPeriod != nil {
				var storedPeriodStart *time.Time
				if e.PeriodStart.Valid {
					storedPeriodStart = ptr.To(e.PeriodStart.Time.UTC())
				}
				basis := period.NewBasis(e.StartLicenseDate.Time.UTC(), e.BillingStatus,
					pgtime.PgTimeStampToTimePtr(e.BillingAnchorAt), pgtime.PgTimeStampToTimePtr(e.LiveEndedAt))
				window, _, err := period.ResolveCurrentOn(now, storedPeriodStart, period.ResetPeriod(*e.ResetPeriod), period.ResetAnchor(*e.ResetAnchor), basis)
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
				return nil, kaitenerrors.Validation("GetEntitlementsUsageMetrics.MissingLicenseValue", "license entitlement carries no value")
			}
			resolvedValue = *limit
		}

		licenseSlug := ""
		if e.LicenseSlug != nil {
			licenseSlug = *e.LicenseSlug
		}
		provenance, err := entitlementUsageSchema.ParseProvenance(e.Provenance)
		if err != nil {
			return nil, err
		}
		var reserved *string
		if e.EntitlementType == db.EntitlementTypeNUMBERAICREDIT {
			text := decimal.NewFromBigInt(e.Reserved.Int, e.Reserved.Exp).String()
			reserved = &text
		}
		// A RESOURCE entitlement reads as its highest counter -- the pair's row
		// is its summary -- and says how many counters stand behind it.
		var resources *entitlementUsageSchema.UsageResources
		if e.LimitScope == db.EntitlementLimitScopeRESOURCE {
			resources = entitlementUsageSchema.NewUsageResources(e.ResourceCount, e.ResourcesAtLimit, closedWindow)
		}
		result = append(result, entitlementUsageSchema.EntitlementUsage{
			Reserved:                       reserved,
			EntitlementID:                  e.EntitlementID,
			EntitlementSlug:                e.EntitlementSlug,
			LicenseID:                      e.LicenseID,
			LicenseSlug:                    licenseSlug,
			Value:                          resolvedValue,
			Limit:                          limit,
			CurrentPeriodStart:             currentPeriodStart,
			CurrentPeriodEnd:               currentPeriodEnd,
			LimitCapExceededOveragePercent: e.EffectiveOveragePercent,
			Source:                         e.Source,
			Provenance:                     provenance,
			Resources:                      resources,
		})
	}
	return result, nil
}

func (r *QueryRepository) resolveInstanceSlug(ctx context.Context, instanceSlug string, organizationID uuid.UUID) (uuid.UUID, error) {
	instance, err := r.repository.GetOneInstance(ctx, db.GetOneInstanceParams{
		OrganizationID: organizationID,
		Slug:           instanceSlug,
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return uuid.UUID{}, kaitenerrors.NotFoundf("GetEntitlementsUsageMetrics.InstanceNotFound", "Instance with slug %q not found", instanceSlug)
		}
		return uuid.UUID{}, err
	}
	return instance.ID, nil
}
