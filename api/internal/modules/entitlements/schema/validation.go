package schema

import (
	"errors"
	"fmt"
	"regexp"
	"strings"

	"github.com/shopspring/decimal"

	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/period"
)

const maxIconLength = 64

// iconTokenPattern matches a provider-namespaced icon token: "provider:name"
// (e.g. "lucide:rocket"). Both segments are lowercase kebab-case.
var iconTokenPattern = regexp.MustCompile(`^[a-z0-9]+:[a-z0-9]+(-[a-z0-9]+)*$`)

// SupportedIconProviders is the allow-list of accepted icon providers. This is the
// abstraction boundary: the backend validates the token *shape* and provider only,
// never the concrete icon catalog of any library. Adding a new provider (heroicons,
// custom assets, …) is a one-line change here with no coupling to the icon library.
var SupportedIconProviders = map[string]struct{}{
	"lucide": {},
}

// ValidateIcon checks that an icon token is well-formed and uses a supported
// provider. An empty token is rejected; callers should skip validation when the
// icon is unset (nil).
func ValidateIcon(icon string) error {
	if len(icon) > maxIconLength {
		return fmt.Errorf("icon must be at most %d characters", maxIconLength)
	}
	if !iconTokenPattern.MatchString(icon) {
		return fmt.Errorf("icon must match the provider:name format, e.g. lucide:rocket")
	}

	provider := icon[:strings.IndexByte(icon, ':')]
	if _, ok := SupportedIconProviders[provider]; !ok {
		return fmt.Errorf("unsupported icon provider %q", provider)
	}

	return nil
}

func IsSupportedAggregationMethod(method AggregationMethod) bool {
	switch method {
	case Count, Sum, Average, Max, Min, Latest:
		return true
	default:
		return false
	}
}

// ValidateUnitsConfiguration enforces the unit-field rules for an entitlement:
// unit fields are only allowed on NUMBER entitlements, unitSingular/unitPlural
// are all-or-none, and the sale unit trio (saleUnitSingular, saleUnitPlural,
// saleUnitFactor) is all-or-none and requires the base unit pair. These rules
// mirror the entitlement_*unit*_check constraints in the database.
func ValidateUnitsConfiguration(
	entitlementType Type,
	unitSingular, unitPlural *string,
	saleUnitSingular, saleUnitPlural *string,
	saleUnitFactor *float64,
) error {
	anyUnitField := unitSingular != nil || unitPlural != nil ||
		saleUnitSingular != nil || saleUnitPlural != nil || saleUnitFactor != nil

	if !IsNumberFamily(entitlementType) && anyUnitField {
		return fmt.Errorf("unit fields are only allowed when type is NUMBER or NUMBER_AI_CREDIT")
	}

	for _, label := range []*string{unitSingular, unitPlural, saleUnitSingular, saleUnitPlural} {
		if label != nil && strings.TrimSpace(*label) == "" {
			return fmt.Errorf("unit labels must not be empty")
		}
	}

	if (unitSingular == nil) != (unitPlural == nil) {
		return fmt.Errorf("unitSingular and unitPlural must be provided together")
	}

	saleUnitFieldsSet := 0
	for _, set := range []bool{saleUnitSingular != nil, saleUnitPlural != nil, saleUnitFactor != nil} {
		if set {
			saleUnitFieldsSet++
		}
	}
	if saleUnitFieldsSet != 0 && saleUnitFieldsSet != 3 {
		return fmt.Errorf("saleUnitSingular, saleUnitPlural and saleUnitFactor must be provided together")
	}
	if saleUnitFieldsSet == 3 && unitSingular == nil {
		return fmt.Errorf("sale unit fields require unitSingular and unitPlural to be set")
	}

	if saleUnitFactor != nil && *saleUnitFactor <= 0 {
		return fmt.Errorf("saleUnitFactor must be greater than 0")
	}

	return nil
}

func ValidateTypeConfiguration(entitlementType Type, aggregationMethod *AggregationMethod) error {
	switch entitlementType {
	case Number, NumberAICredit:
		if aggregationMethod == nil {
			return fmt.Errorf("aggregationMethod is required when type is %s", entitlementType)
		}
		if !IsSupportedAggregationMethod(*aggregationMethod) {
			return fmt.Errorf("aggregationMethod must be one of COUNT, SUM, AVERAGE, MAX, MIN, LATEST")
		}
	case Boolean, Config:
		if aggregationMethod != nil {
			return fmt.Errorf("aggregationMethod must be null when type is %s", entitlementType)
		}
	default:
		return fmt.Errorf("unsupported entitlement type %q", entitlementType)
	}

	return nil
}

// ErrAICreditPoolLimitScope is RESOURCE on a NUMBER_AI_CREDIT pool: a pool is one
// balance per instance, so it is a 422 .AiCreditPoolRequiresInstanceScope rather
// than the 400 of a scope on a type that has none.
var ErrAICreditPoolLimitScope = errors.New("an AI credit pool is one balance per instance: limitScope must be INSTANCE")

// ErrCombinedLimitScope is RESOURCE on a combined entitlement: it sums counters
// that apply to the whole instance, so it counts per instance itself. It is a 422
// .CombinedLimitScopeMustBeInstance rather than the 400 of .InvalidLimitScope: the
// value is a valid one for a NUMBER, it is the combination with usageSource that
// is refused, as with .CombinedAggregationMustBeSum.
var ErrCombinedLimitScope = errors.New("a combined entitlement sums counters that apply to the whole instance, so it counts per instance too: omit limitScope or send INSTANCE")

// ValidateLimitScope enforces where limitScope may be set: on NUMBER (either
// value, but INSTANCE only for a combined one, ErrCombinedLimitScope otherwise)
// and on NUMBER_AI_CREDIT (INSTANCE only, ErrAICreditPoolLimitScope otherwise);
// BOOLEAN and CONFIG have no counter to scope, so any value is refused there. A
// nil scope is always valid -- it means INSTANCE, or none. usageSource is the one
// the request names, nil for the default (calculated).
// Mirrors entitlement_limit_scope_resource_check and
// entitlement_limit_scope_combined_check in the database. Does not enforce
// immutability: that is checked against the stored entitlement at the update
// handler layer.
func ValidateLimitScope(entitlementType Type, usageSource *UsageSource, scope *LimitScope) error {
	if scope == nil {
		return nil
	}
	if *scope != LimitScopeInstance && *scope != LimitScopeResource {
		return fmt.Errorf("limitScope must be one of INSTANCE, RESOURCE")
	}
	switch entitlementType {
	case Number:
		if *scope == LimitScopeResource && usageSource != nil && *usageSource == CombinedUsage {
			return ErrCombinedLimitScope
		}
		return nil
	case NumberAICredit:
		if *scope == LimitScopeResource {
			return ErrAICreditPoolLimitScope
		}
		return nil
	default:
		return fmt.Errorf("limitScope is only allowed when type is NUMBER or NUMBER_AI_CREDIT")
	}
}

// ValidateResetConfiguration enforces the periodic-usage-window rules for
// entitlement.resetPeriod/resetAnchor: resetAnchor is required exactly when
// resetPeriod is set, periodic reset is only allowed for NUMBER-family
// entitlements (NUMBER, NUMBER_AI_CREDIT), and it is incompatible with
// aggregationMethod LATEST, since a "most recent value" has no meaningful
// per-window reset. Mirrors the entitlement_reset_anchor_required_check,
// entitlement_reset_period_number_family_check and
// entitlement_reset_period_latest_check constraints in the database. Does
// not enforce immutability -- that is the one-way-door rule, checked by
// comparing against the stored entitlement at the update handler layer.
func ValidateResetConfiguration(entitlementType Type, aggregationMethod *AggregationMethod, resetPeriod *period.ResetPeriod, resetAnchor *period.ResetAnchor) error {
	if resetPeriod == nil {
		if resetAnchor != nil {
			return fmt.Errorf("resetAnchor must be null when resetPeriod is null")
		}
		return nil
	}

	if !resetPeriod.Valid() {
		return fmt.Errorf("resetPeriod must be one of HOUR, DAY, WEEK, MONTH, YEAR")
	}
	if resetAnchor == nil {
		return fmt.Errorf("resetAnchor is required when resetPeriod is set")
	}
	if !resetAnchor.Valid() {
		return fmt.Errorf("resetAnchor must be one of CALENDAR, LICENSE_START, BILLING_PERIOD")
	}
	if !IsNumberFamily(entitlementType) {
		return fmt.Errorf("resetPeriod is only allowed when type is NUMBER or NUMBER_AI_CREDIT")
	}
	if aggregationMethod != nil && *aggregationMethod == Latest {
		return fmt.Errorf("resetPeriod is incompatible with aggregationMethod LATEST")
	}
	if *resetAnchor == period.BillingPeriod && *resetPeriod != period.Month && *resetPeriod != period.Year {
		return ErrBillingPeriodCadence
	}

	return nil
}

// ErrBillingPeriodCadence is BILLING_PERIOD on a cadence other than MONTH or
// YEAR (entitlement_reset_anchor_billing_period_check, V32-04): a 422
// .InvalidResetAnchor, not the 400 of the other reset rules.
var ErrBillingPeriodCadence = errors.New("resetAnchor BILLING_PERIOD takes resetPeriod MONTH or YEAR")

// ValidateWarningThresholdConfiguration enforces the entitlement-level
// early-warning field: warningThresholdPercent is only meaningful for
// entitlements that report numeric usage (NUMBER and NUMBER_AI_CREDIT).
//
// Enforcement itself (hard/soft/unlimited) is not a catalogue-level concern: it
// is derived per license grant from the grant's own value and
// limit_cap_exceeded_overage_percent, not validated here.
func ValidateWarningThresholdConfiguration(entitlementType Type, warningThresholdPercent *int32) error {
	if !IsNumberFamily(entitlementType) {
		if warningThresholdPercent != nil {
			return fmt.Errorf("warningThresholdPercent is only allowed when type is NUMBER or NUMBER_AI_CREDIT")
		}
		return nil
	}

	if warningThresholdPercent != nil && (*warningThresholdPercent < 0 || *warningThresholdPercent > 100) {
		return fmt.Errorf("warningThresholdPercent must be between 0 and 100")
	}

	return nil
}

// ValidateUsageSourceConfiguration enforces where usageSource may appear: a
// NUMBER takes either value, a NUMBER_AI_CREDIT pool is always calculated (its
// accounting is its own, and it has no sum to be one of), and BOOLEAN and
// CONFIG entitlements have no usage to say the source of. An absent usageSource
// is always valid: it is CALCULATED_USAGE for a NUMBER-family entitlement, and
// nothing for the others.
func ValidateUsageSourceConfiguration(entitlementType Type, usageSource *UsageSource) error {
	if usageSource == nil {
		return nil
	}

	if *usageSource != CalculatedUsage && *usageSource != CombinedUsage {
		return fmt.Errorf("usageSource must be one of CALCULATED_USAGE, COMBINED_USAGE")
	}

	switch entitlementType {
	case Number:
		return nil
	case NumberAICredit:
		if *usageSource != CalculatedUsage {
			return fmt.Errorf("usageSource must be CALCULATED_USAGE when type is NUMBER_AI_CREDIT")
		}
		return nil
	default:
		return fmt.Errorf("usageSource is only allowed when type is NUMBER or NUMBER_AI_CREDIT")
	}
}

// The ways a combined entitlement's sources are refused before anything is read
// from the database, for the handlers to tell apart with errors.Is: each is its
// own error code.
var (
	ErrSourcesRequired = errors.New("a combined entitlement sums at least two sources")
	ErrSourceDuplicate = errors.New("a source can be named only once")
	ErrSourceWeight    = errors.New("a source weight must be an exact decimal, strictly positive, with at most 8 integer digits and 10 decimals")
)

// sourceWeightPattern is the contract's pattern for a weight: the one of the AI
// conversion rates, which is what NUMERIC(18,10) holds.
var sourceWeightPattern = regexp.MustCompile(`^[0-9]{1,8}(\.[0-9]{1,10})?$`)

// ParsedSource is a source with its weight as the exact decimal it is.
type ParsedSource struct {
	EntitlementSlug string
	Weight          decimal.Decimal
}

// ValidateCombinedSources checks the sources a combined entitlement names: at
// least two, each named once, each weight a strictly positive exact decimal
// (1 when omitted). It reads nothing: that the sources exist, and what they
// are, is checked against the database under their lock.
func ValidateCombinedSources(sources []EntitlementSource) ([]ParsedSource, error) {
	if len(sources) < 2 {
		return nil, ErrSourcesRequired
	}

	parsed := make([]ParsedSource, 0, len(sources))
	seen := make(map[string]struct{}, len(sources))
	for _, source := range sources {
		if _, named := seen[source.EntitlementSlug]; named {
			return nil, fmt.Errorf("%w: %q", ErrSourceDuplicate, source.EntitlementSlug)
		}
		seen[source.EntitlementSlug] = struct{}{}

		weight := decimal.NewFromInt(1)
		if source.Weight != "" {
			if !sourceWeightPattern.MatchString(source.Weight) {
				return nil, fmt.Errorf("%w: %q of %q", ErrSourceWeight, source.Weight, source.EntitlementSlug)
			}
			weight, _ = decimal.NewFromString(source.Weight) // the pattern admits only what parses
			if !weight.IsPositive() {
				return nil, fmt.Errorf("%w: %q of %q", ErrSourceWeight, source.Weight, source.EntitlementSlug)
			}
		}
		parsed = append(parsed, ParsedSource{EntitlementSlug: source.EntitlementSlug, Weight: weight})
	}

	return parsed, nil
}
