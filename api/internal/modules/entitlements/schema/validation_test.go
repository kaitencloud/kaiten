package schema_test

import (
	"errors"
	"testing"

	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/period"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
)

func TestValidateIcon(t *testing.T) {
	tests := []struct {
		name    string
		icon    string
		wantErr bool
	}{
		{"Valid simple", "lucide:rocket", false},
		{"Valid kebab name", "lucide:circle-slash", false},
		{"Valid digits", "lucide:a-arrow-down", false},
		{"Invalid no provider", "rocket", true},
		{"Invalid unknown provider", "heroicons:rocket", true},
		{"Invalid empty", "", true},
		{"Invalid empty name", "lucide:", true},
		{"Invalid empty provider", ":rocket", true},
		{"Invalid uppercase", "lucide:Rocket", true},
		{"Invalid trailing dash", "lucide:rocket-", true},
		{"Invalid space", "lucide:rocket ship", true},
		{"Invalid double separator", "lucide:rocket:ship", true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := schema.ValidateIcon(tt.icon)
			if (err != nil) != tt.wantErr {
				t.Errorf("ValidateIcon(%q) error = %v, wantErr %v", tt.icon, err, tt.wantErr)
			}
		})
	}
}

func TestValidateUnitsConfiguration(t *testing.T) {
	tests := []struct {
		name             string
		entitlementType  schema.Type
		unitSingular     *string
		unitPlural       *string
		saleUnitSingular *string
		saleUnitPlural   *string
		saleUnitFactor   *float64
		wantErr          bool
	}{
		{name: "Number without units", entitlementType: schema.Number, wantErr: false},
		{name: "Boolean without units", entitlementType: schema.Boolean, wantErr: false},
		{name: "Config without units", entitlementType: schema.Config, wantErr: false},
		{
			name:            "Number with base pair only",
			entitlementType: schema.Number,
			unitSingular:    ptr.To("seat"), unitPlural: ptr.To("seats"),
			wantErr: false,
		},
		{
			name:            "Number with full unit configuration",
			entitlementType: schema.Number,
			unitSingular:    ptr.To("seat"), unitPlural: ptr.To("seats"),
			saleUnitSingular: ptr.To("pack"), saleUnitPlural: ptr.To("packs"),
			saleUnitFactor: ptr.To(3.0),
			wantErr:        false,
		},
		{
			name:            "Number with decimal factor",
			entitlementType: schema.Number,
			unitSingular:    ptr.To("MB"), unitPlural: ptr.To("MB"),
			saleUnitSingular: ptr.To("GB"), saleUnitPlural: ptr.To("GB"),
			saleUnitFactor: ptr.To(1000.5),
			wantErr:        false,
		},
		{
			name:            "Boolean with base pair",
			entitlementType: schema.Boolean,
			unitSingular:    ptr.To("seat"), unitPlural: ptr.To("seats"),
			wantErr: true,
		},
		{
			name:            "Config with factor only",
			entitlementType: schema.Config,
			saleUnitFactor:  ptr.To(3.0),
			wantErr:         true,
		},
		{
			name:            "Singular without plural",
			entitlementType: schema.Number,
			unitSingular:    ptr.To("seat"),
			wantErr:         true,
		},
		{
			name:            "Plural without singular",
			entitlementType: schema.Number,
			unitPlural:      ptr.To("seats"),
			wantErr:         true,
		},
		{
			name:            "Sale singular alone",
			entitlementType: schema.Number,
			unitSingular:    ptr.To("seat"), unitPlural: ptr.To("seats"),
			saleUnitSingular: ptr.To("pack"),
			wantErr:          true,
		},
		{
			name:            "Sale pair without factor",
			entitlementType: schema.Number,
			unitSingular:    ptr.To("seat"), unitPlural: ptr.To("seats"),
			saleUnitSingular: ptr.To("pack"), saleUnitPlural: ptr.To("packs"),
			wantErr: true,
		},
		{
			name:             "Sale trio without base pair",
			entitlementType:  schema.Number,
			saleUnitSingular: ptr.To("pack"), saleUnitPlural: ptr.To("packs"),
			saleUnitFactor: ptr.To(3.0),
			wantErr:        true,
		},
		{
			name:            "Factor zero",
			entitlementType: schema.Number,
			unitSingular:    ptr.To("seat"), unitPlural: ptr.To("seats"),
			saleUnitSingular: ptr.To("pack"), saleUnitPlural: ptr.To("packs"),
			saleUnitFactor: ptr.To(0.0),
			wantErr:        true,
		},
		{
			name:            "Factor negative",
			entitlementType: schema.Number,
			unitSingular:    ptr.To("seat"), unitPlural: ptr.To("seats"),
			saleUnitSingular: ptr.To("pack"), saleUnitPlural: ptr.To("packs"),
			saleUnitFactor: ptr.To(-1.0),
			wantErr:        true,
		},
		{
			name:            "Empty label",
			entitlementType: schema.Number,
			unitSingular:    ptr.To(""), unitPlural: ptr.To("seats"),
			wantErr: true,
		},
		{
			name:            "Whitespace label",
			entitlementType: schema.Number,
			unitSingular:    ptr.To("seat"), unitPlural: ptr.To("   "),
			wantErr: true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := schema.ValidateUnitsConfiguration(
				tt.entitlementType,
				tt.unitSingular, tt.unitPlural,
				tt.saleUnitSingular, tt.saleUnitPlural, tt.saleUnitFactor,
			)
			if (err != nil) != tt.wantErr {
				t.Errorf("ValidateUnitsConfiguration(%s) error = %v, wantErr %v", tt.name, err, tt.wantErr)
			}
		})
	}
}

func TestValidateIcon_TooLong(t *testing.T) {
	long := "lucide:"
	for range 70 {
		long += "a"
	}
	if err := schema.ValidateIcon(long); err == nil {
		t.Errorf("ValidateIcon(%q) expected error for length > %d", long, 64)
	}
}

func TestValidateTypeConfiguration(t *testing.T) {
	tests := []struct {
		name              string
		entitlementType   schema.Type
		aggregationMethod *schema.AggregationMethod
		wantErr           bool
	}{
		{"Number defaults to Sum", schema.Number, ptr.To(schema.Sum), false},
		{"Number with Count", schema.Number, ptr.To(schema.Count), false},
		{"Number with Average", schema.Number, ptr.To(schema.Average), false},
		{"Number with Min", schema.Number, ptr.To(schema.Min), false},
		{"Number with Max", schema.Number, ptr.To(schema.Max), false},
		{"Number with Latest", schema.Number, ptr.To(schema.Latest), false},
		{"Number without aggregationMethod", schema.Number, nil, true},
		{"Number with unsupported aggregationMethod", schema.Number, ptr.To(schema.AggregationMethod("BOGUS")), true},
		{"Boolean without aggregationMethod", schema.Boolean, nil, false},
		{"Boolean with aggregationMethod", schema.Boolean, ptr.To(schema.Sum), true},
		{"Config without aggregationMethod", schema.Config, nil, false},
		{"Config with aggregationMethod", schema.Config, ptr.To(schema.Sum), true},
		{"Unsupported entitlement type", schema.Type("BOGUS"), nil, true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := schema.ValidateTypeConfiguration(tt.entitlementType, tt.aggregationMethod)
			if (err != nil) != tt.wantErr {
				t.Errorf("ValidateTypeConfiguration(%s) error = %v, wantErr %v", tt.name, err, tt.wantErr)
			}
		})
	}
}

func TestValidateResetConfiguration(t *testing.T) {
	tests := []struct {
		name              string
		entitlementType   schema.Type
		aggregationMethod *schema.AggregationMethod
		resetPeriod       *period.ResetPeriod
		resetAnchor       *period.ResetAnchor
		wantErr           bool
	}{
		{"Lifetime Number", schema.Number, ptr.To(schema.Sum), nil, nil, false},
		{"Lifetime Boolean", schema.Boolean, nil, nil, nil, false},
		{"Number monthly calendar", schema.Number, ptr.To(schema.Sum), ptr.To(period.Month), ptr.To(period.Calendar), false},
		{"Number hourly license start", schema.Number, ptr.To(schema.Count), ptr.To(period.Hour), ptr.To(period.LicenseStart), false},
		{"NumberAICredit monthly calendar", schema.NumberAICredit, ptr.To(schema.Sum), ptr.To(period.Month), ptr.To(period.Calendar), false},
		{"All five cadences", schema.Number, ptr.To(schema.Sum), ptr.To(period.Year), ptr.To(period.Calendar), false},

		{"Anchor without period", schema.Number, ptr.To(schema.Sum), nil, ptr.To(period.Calendar), true},
		{"Period without anchor", schema.Number, ptr.To(schema.Sum), ptr.To(period.Month), nil, true},
		{"Unsupported period value", schema.Number, ptr.To(schema.Sum), ptr.To(period.ResetPeriod("DECADE")), ptr.To(period.Calendar), true},
		{"Unsupported anchor value", schema.Number, ptr.To(schema.Sum), ptr.To(period.Month), ptr.To(period.ResetAnchor("SOLSTICE")), true},
		{"Boolean with reset period", schema.Boolean, nil, ptr.To(period.Month), ptr.To(period.Calendar), true},
		{"Config with reset period", schema.Config, nil, ptr.To(period.Month), ptr.To(period.Calendar), true},
		{"Number with LATEST rejected", schema.Number, ptr.To(schema.Latest), ptr.To(period.Month), ptr.To(period.Calendar), true},
		{"NumberAICredit with LATEST rejected", schema.NumberAICredit, ptr.To(schema.Latest), ptr.To(period.Day), ptr.To(period.Calendar), true},
		{"LATEST without reset period is fine", schema.Number, ptr.To(schema.Latest), nil, nil, false},
		{"Number monthly billing period", schema.Number, ptr.To(schema.Sum), ptr.To(period.Month), ptr.To(period.BillingPeriod), false},
		{"Number yearly billing period", schema.Number, ptr.To(schema.Sum), ptr.To(period.Year), ptr.To(period.BillingPeriod), false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := schema.ValidateResetConfiguration(tt.entitlementType, tt.aggregationMethod, tt.resetPeriod, tt.resetAnchor)
			if (err != nil) != tt.wantErr {
				t.Errorf("ValidateResetConfiguration(%s) error = %v, wantErr %v", tt.name, err, tt.wantErr)
			}
		})
	}
}

// TestValidateResetConfiguration_BillingPeriodCadence: BILLING_PERIOD takes
// MONTH or YEAR only, and says so with its own error, the 422 of V32-04.
func TestValidateResetConfiguration_BillingPeriodCadence(t *testing.T) {
	for _, cadence := range []period.ResetPeriod{period.Hour, period.Day, period.Week} {
		t.Run(string(cadence), func(t *testing.T) {
			err := schema.ValidateResetConfiguration(schema.Number, ptr.To(schema.Sum), ptr.To(cadence), ptr.To(period.BillingPeriod))
			if !errors.Is(err, schema.ErrBillingPeriodCadence) {
				t.Errorf("ValidateResetConfiguration(%s, BILLING_PERIOD) error = %v, want ErrBillingPeriodCadence", cadence, err)
			}
		})
	}
}

func TestIsSupportedAggregationMethod(t *testing.T) {
	tests := []struct {
		name   string
		method schema.AggregationMethod
		want   bool
	}{
		{"Count", schema.Count, true},
		{"Sum", schema.Sum, true},
		{"Average", schema.Average, true},
		{"Min", schema.Min, true},
		{"Max", schema.Max, true},
		{"Latest", schema.Latest, true},
		{"Empty", "", false},
		{"Unsupported", "BOGUS", false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := schema.IsSupportedAggregationMethod(tt.method); got != tt.want {
				t.Errorf("IsSupportedAggregationMethod(%s) = %v, want %v", tt.method, got, tt.want)
			}
		})
	}
}

func TestValidateUsageSourceConfiguration(t *testing.T) {
	tests := []struct {
		name            string
		entitlementType schema.Type
		usageSource     *schema.UsageSource
		wantErr         bool
	}{
		{"Number omitted is the default", schema.Number, nil, false},
		{"Number calculated", schema.Number, ptr.To(schema.CalculatedUsage), false},
		{"Number combined", schema.Number, ptr.To(schema.CombinedUsage), false},
		{"Credit pool omitted", schema.NumberAICredit, nil, false},
		{"Credit pool calculated", schema.NumberAICredit, ptr.To(schema.CalculatedUsage), false},
		{"Credit pool is never combined", schema.NumberAICredit, ptr.To(schema.CombinedUsage), true},
		{"Boolean omitted", schema.Boolean, nil, false},
		{"Boolean carries none, calculated", schema.Boolean, ptr.To(schema.CalculatedUsage), true},
		{"Boolean carries none, combined", schema.Boolean, ptr.To(schema.CombinedUsage), true},
		{"Config omitted", schema.Config, nil, false},
		{"Config carries none", schema.Config, ptr.To(schema.CalculatedUsage), true},
		{"Unknown value", schema.Number, ptr.To(schema.UsageSource("RAW_EVENT")), true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := schema.ValidateUsageSourceConfiguration(tt.entitlementType, tt.usageSource)
			if (err != nil) != tt.wantErr {
				t.Errorf("ValidateUsageSourceConfiguration(%s, %v) error = %v, wantErr %v", tt.entitlementType, tt.usageSource, err, tt.wantErr)
			}
		})
	}
}

func TestValidateCombinedSources(t *testing.T) {
	source := func(slug, weight string) schema.EntitlementSource {
		return schema.EntitlementSource{EntitlementSlug: slug, Weight: weight}
	}

	t.Run("weights are exact decimals, 1 when omitted", func(t *testing.T) {
		parsed, err := schema.ValidateCombinedSources([]schema.EntitlementSource{
			source("a-source", "0.4"), source("b-source", ""), source("c-source", "0.40"), source("d-source", "12345678.1234567891"),
		})
		if err != nil {
			t.Fatalf("ValidateCombinedSources() error = %v", err)
		}
		got := make([]string, len(parsed))
		for i, p := range parsed {
			got[i] = p.EntitlementSlug + "=" + p.Weight.String()
		}
		want := []string{"a-source=0.4", "b-source=1", "c-source=0.4", "d-source=12345678.1234567891"}
		for i := range want {
			if got[i] != want[i] {
				t.Errorf("source %d = %s, want %s", i, got[i], want[i])
			}
		}
	})

	t.Run("weights do not have to add up to 1", func(t *testing.T) {
		if _, err := schema.ValidateCombinedSources([]schema.EntitlementSource{source("a-source", "3"), source("b-source", "0.001")}); err != nil {
			t.Errorf("weights 3 and 0.001: %v", err)
		}
	})

	refused := []struct {
		name    string
		sources []schema.EntitlementSource
		want    error
	}{
		{"none", nil, schema.ErrSourcesRequired},
		{"one", []schema.EntitlementSource{source("a-source", "1")}, schema.ErrSourcesRequired},
		{"a source named twice", []schema.EntitlementSource{source("a-source", "1"), source("a-source", "2")}, schema.ErrSourceDuplicate},
		{"zero", []schema.EntitlementSource{source("a-source", "0"), source("b-source", "1")}, schema.ErrSourceWeight},
		{"zero with decimals", []schema.EntitlementSource{source("a-source", "0.0"), source("b-source", "1")}, schema.ErrSourceWeight},
		{"negative", []schema.EntitlementSource{source("a-source", "-1"), source("b-source", "1")}, schema.ErrSourceWeight},
		{"not a number", []schema.EntitlementSource{source("a-source", "abc"), source("b-source", "1")}, schema.ErrSourceWeight},
		{"an exponent", []schema.EntitlementSource{source("a-source", "1e3"), source("b-source", "1")}, schema.ErrSourceWeight},
		{"a sign", []schema.EntitlementSource{source("a-source", "+1"), source("b-source", "1")}, schema.ErrSourceWeight},
		{"more than 8 integer digits", []schema.EntitlementSource{source("a-source", "123456789"), source("b-source", "1")}, schema.ErrSourceWeight},
		{"more than 10 decimals", []schema.EntitlementSource{source("a-source", "0.12345678901"), source("b-source", "1")}, schema.ErrSourceWeight},
		{"a trailing point", []schema.EntitlementSource{source("a-source", "1."), source("b-source", "1")}, schema.ErrSourceWeight},
	}
	for _, tt := range refused {
		t.Run(tt.name, func(t *testing.T) {
			_, err := schema.ValidateCombinedSources(tt.sources)
			if !errors.Is(err, tt.want) {
				t.Errorf("ValidateCombinedSources() error = %v, want %v", err, tt.want)
			}
		})
	}
}

func TestValidateLimitScope(t *testing.T) {
	resource, instance := ptr.To(schema.LimitScopeResource), ptr.To(schema.LimitScopeInstance)
	calculated, combined := ptr.To(schema.CalculatedUsage), ptr.To(schema.CombinedUsage)

	tests := []struct {
		name            string
		entitlementType schema.Type
		usageSource     *schema.UsageSource
		scope           *schema.LimitScope
		wantErr         bool
		wantPool        bool // the 422 of a credit pool, not the 400 of a type with no scope
		wantCombined    bool // the 422 of a combined entitlement, which counts per instance too
	}{
		{name: "no scope on a number", entitlementType: schema.Number},
		{name: "no scope on a flag", entitlementType: schema.Boolean},
		{name: "no scope on a pool", entitlementType: schema.NumberAICredit},
		{name: "RESOURCE on a number", entitlementType: schema.Number, scope: resource},
		{name: "INSTANCE on a number", entitlementType: schema.Number, scope: instance},
		{name: "INSTANCE on a pool", entitlementType: schema.NumberAICredit, scope: instance},
		{name: "RESOURCE on a pool", entitlementType: schema.NumberAICredit, scope: resource, wantErr: true, wantPool: true},
		{name: "RESOURCE on a flag", entitlementType: schema.Boolean, scope: resource, wantErr: true},
		{name: "INSTANCE on a flag", entitlementType: schema.Boolean, scope: instance, wantErr: true},
		{name: "RESOURCE on a config", entitlementType: schema.Config, scope: resource, wantErr: true},
		{name: "INSTANCE on a config", entitlementType: schema.Config, scope: instance, wantErr: true},
		{name: "unknown scope", entitlementType: schema.Number, scope: ptr.To(schema.LimitScope("TENANT")), wantErr: true},

		// A combined entitlement sums counters that apply to the whole instance: it counts per
		// instance itself.
		{name: "no scope on a combined number", entitlementType: schema.Number, usageSource: combined},
		{name: "INSTANCE on a combined number", entitlementType: schema.Number, usageSource: combined, scope: instance},
		{name: "RESOURCE on a combined number", entitlementType: schema.Number, usageSource: combined, scope: resource, wantErr: true, wantCombined: true},
		{name: "RESOURCE on a calculated number", entitlementType: schema.Number, usageSource: calculated, scope: resource},
		{name: "INSTANCE on a calculated number", entitlementType: schema.Number, usageSource: calculated, scope: instance},
		// Each of the other refusals still says what it was: the type and the value come first.
		{name: "RESOURCE on a combined pool is the pool's", entitlementType: schema.NumberAICredit, usageSource: combined, scope: resource, wantErr: true, wantPool: true},
		{name: "RESOURCE on a combined flag is the flag's", entitlementType: schema.Boolean, usageSource: combined, scope: resource, wantErr: true},
		{name: "an unknown scope on a combined number is no combined refusal", entitlementType: schema.Number, usageSource: combined, scope: ptr.To(schema.LimitScope("TENANT")), wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := schema.ValidateLimitScope(tt.entitlementType, tt.usageSource, tt.scope)
			if (err != nil) != tt.wantErr {
				t.Fatalf("ValidateLimitScope(%s, %v, %v) error = %v, wantErr %v", tt.entitlementType, tt.usageSource, tt.scope, err, tt.wantErr)
			}
			if got := errors.Is(err, schema.ErrAICreditPoolLimitScope); got != tt.wantPool {
				t.Errorf("ValidateLimitScope(%s, %v, %v) is the credit pool's refusal = %v, want %v", tt.entitlementType, tt.usageSource, tt.scope, got, tt.wantPool)
			}
			if got := errors.Is(err, schema.ErrCombinedLimitScope); got != tt.wantCombined {
				t.Errorf("ValidateLimitScope(%s, %v, %v) is the combined entitlement's refusal = %v, want %v", tt.entitlementType, tt.usageSource, tt.scope, got, tt.wantCombined)
			}
		})
	}
}
