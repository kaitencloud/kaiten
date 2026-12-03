package account

import (
	"math"
	"regexp"

	"github.com/google/uuid"
)

const (
	maxMetrics  = 64
	maxQuantity = 1<<53 - 1 // JavaScript's maximum safe integer, also for numeric bounds.
)

var catalogSlug = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,99}$`)

// BoundPlanUsage is the typed result of the verified relationship read. These
// identifiers and the binding proof are internal only, not Console data.
type BoundPlanUsage struct {
	TenantID           uuid.UUID
	InstanceID         uuid.UUID
	CustomerID         uuid.UUID
	InstanceSlug       string
	LicenseSlug        string
	SubscriptionStatus string           // Empty only when no subscription exists.
	NumericUsage       []ObservedMetric // NUMBER and NUMBER_AI_CREDIT; non-nil, even if empty.
}

type ObservedMetric struct {
	Slug  string
	Limit *float64 // Required; -1 denotes an unlimited numeric quota (as in the portal).
	Used  *float64 // Nil for an unobserved value, distinct from zero.
}

// PlanUsage describes a display snapshot only. It does not authorize feature
// access, replace the vendor portal, or say that a customer may pay or upgrade.
type PlanUsage struct {
	LicenseSlug        string   `json:"licenseSlug"`
	SubscriptionStatus *string  `json:"subscriptionStatus"`
	Metrics            []Metric `json:"metrics"`
}

type Metric struct {
	Slug  string   `json:"slug"`
	Limit *float64 `json:"limit"` // Null means unlimited, never an unknown limit.
	Used  *float64 `json:"used"`
}

func project(tenantID uuid.UUID, bound BoundPlanUsage) (PlanUsage, bool) {
	if bound.TenantID != tenantID || bound.InstanceID == uuid.Nil || bound.CustomerID == uuid.Nil || bound.InstanceSlug != tenantID.String() {
		return PlanUsage{}, false
	}
	if !validSlug(bound.LicenseSlug) || bound.NumericUsage == nil || len(bound.NumericUsage) > maxMetrics {
		return PlanUsage{}, false
	}
	out := PlanUsage{LicenseSlug: bound.LicenseSlug, Metrics: make([]Metric, 0, len(bound.NumericUsage))}
	switch bound.SubscriptionStatus {
	case "INCOMPLETE", "TRIAL", "ACTIVE", "PAST_DUE", "CANCELED":
		out.SubscriptionStatus = &bound.SubscriptionStatus
	case "": // No subscription; JSON null.
	default:
		return PlanUsage{}, false
	}
	seen := make(map[string]bool, len(bound.NumericUsage))
	for _, obs := range bound.NumericUsage {
		if !validSlug(obs.Slug) || seen[obs.Slug] || obs.Limit == nil {
			return PlanUsage{}, false
		}
		seen[obs.Slug] = true
		metric := Metric{Slug: obs.Slug}
		if limit := *obs.Limit; limit != -1 {
			if !validQuantity(limit) {
				return PlanUsage{}, false
			}
			metric.Limit = &limit
		}
		if obs.Used != nil {
			used := *obs.Used
			if !validQuantity(used) {
				return PlanUsage{}, false
			}
			metric.Used = &used
		}
		out.Metrics = append(out.Metrics, metric)
	}
	return out, true
}

func validSlug(slug string) bool { return len(slug) <= 100 && catalogSlug.MatchString(slug) }

func validQuantity(n float64) bool { return !math.IsNaN(n) && n >= 0 && n <= maxQuantity }
