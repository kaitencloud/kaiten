package dbmap_test

import (
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/infrastructure/dbmap"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/schema"
)

// limitScope is meaningful for the NUMBER family only, like usageSource: the
// column is stored, defaulted, on every row, and BOOLEAN and CONFIG never expose
// it. The two are independent of each other: a row reports the one it stores,
// whatever the other says.
func TestToEntitlement_LimitScopeIsReportedForTheNumberFamilyOnly(t *testing.T) {
	for _, tt := range []struct {
		entitlementType db.EntitlementType
		usageSource     db.EntitlementUsageSource
		limitScope      db.EntitlementLimitScope
		wantUsageSource *schema.UsageSource
		wantLimitScope  *schema.LimitScope
	}{
		{db.EntitlementTypeNUMBER, db.EntitlementUsageSourceCALCULATEDUSAGE, db.EntitlementLimitScopeINSTANCE, usageSource(schema.CalculatedUsage), limitScope(schema.LimitScopeInstance)},
		{db.EntitlementTypeNUMBER, db.EntitlementUsageSourceCALCULATEDUSAGE, db.EntitlementLimitScopeRESOURCE, usageSource(schema.CalculatedUsage), limitScope(schema.LimitScopeResource)},
		{db.EntitlementTypeNUMBER, db.EntitlementUsageSourceCOMBINEDUSAGE, db.EntitlementLimitScopeINSTANCE, usageSource(schema.CombinedUsage), limitScope(schema.LimitScopeInstance)},
		{db.EntitlementTypeNUMBERAICREDIT, db.EntitlementUsageSourceCALCULATEDUSAGE, db.EntitlementLimitScopeINSTANCE, usageSource(schema.CalculatedUsage), limitScope(schema.LimitScopeInstance)},
		{db.EntitlementTypeBOOLEAN, db.EntitlementUsageSourceCALCULATEDUSAGE, db.EntitlementLimitScopeINSTANCE, nil, nil},
		{db.EntitlementTypeCONFIG, db.EntitlementUsageSourceCALCULATEDUSAGE, db.EntitlementLimitScopeINSTANCE, nil, nil},
	} {
		t.Run(string(tt.entitlementType)+"/"+string(tt.usageSource)+"/"+string(tt.limitScope), func(t *testing.T) {
			got := dbmap.ToEntitlement(&db.Entitlement{Type: tt.entitlementType, UsageSource: tt.usageSource, LimitScope: tt.limitScope})

			require.Equal(t, tt.wantUsageSource, got.UsageSource)
			require.Equal(t, tt.wantLimitScope, got.LimitScope)
		})
	}
}

func limitScope(s schema.LimitScope) *schema.LimitScope { return &s }
