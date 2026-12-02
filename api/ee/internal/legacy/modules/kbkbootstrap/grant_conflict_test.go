package kbkbootstrap

import (
	"testing"

	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestAssociationConflictRequiresAMatchingStoredGrant(t *testing.T) {
	t.Parallel()
	for _, scenario := range []string{"missing", "drifted", "matching", "read-failure"} {
		t.Run(scenario, func(t *testing.T) {
			fake := newCoreFake()
			client := startCoreFake(t, fake)
			fake.licenses.put("sold", map[string]any{"id": "sold-id", "slug": "sold"})
			fake.entitlements.put(VouchersSlug, map[string]any{"slug": VouchersSlug, "type": "BOOLEAN"})
			fake.failRoute, fake.failStatus = "POST /licenses/sold/entitlements", 409
			if scenario != "missing" {
				fake.grantsOf("sold").put(VouchersSlug, map[string]any{
					"entitlementSlug": VouchersSlug, "value": map[string]any{"type": "boolean", "value": scenario != "drifted"},
				})
			}
			if scenario == "read-failure" {
				// The existing grant causes the association's real duplicate 409;
				// its verification read, not the association, is unavailable.
				fake.failRoute, fake.failStatus = "GET /licenses/sold/entitlements", 503
			}
			held := map[string]sdk.LicenseEntitlement{}
			grant := LicenseGrant{EntitlementSlug: VouchersSlug, IsBoolean: true, Enabled: true}
			err := setGrant(t.Context(), client, "sold", held, grant)
			if scenario == "matching" {
				require.NoError(t, err)
				assert.True(t, grantMatches(grant, held[VouchersSlug]))
			} else {
				require.Error(t, err)
				assert.Empty(t, held, "conflict fabricated a converged snapshot")
			}
			assert.Len(t, fake.bodiesFor("GET", "/licenses/sold/entitlements"), 1, "conflict was not verified")
		})
	}
}

// The guard can become active AFTER the preflight (a concurrent subscription).
// Both a missing grant's association and a drifted grant's update must fail loud,
// leaving the local snapshot and Core unchanged rather than claiming success.
func TestSetGrantRejectsMissingAndDriftedBilledContracts(t *testing.T) {
	t.Parallel()
	for _, scenario := range []string{"missing", "drifted"} {
		t.Run(scenario, func(t *testing.T) {
			fake := newCoreFake()
			client := startCoreFake(t, fake)
			fake.licenses.put("sold", map[string]any{"id": "sold-id", "slug": "sold"})
			fake.entitlements.put(VouchersSlug, map[string]any{"slug": VouchersSlug, "type": "BOOLEAN"})
			fake.prices["sold"] = []map[string]any{{"id": "selected-price"}}
			fake.subscriptions["payer"] = map[string]any{
				"status": "ACTIVE", "basePrice": map[string]any{"id": "selected-price"},
			}
			held := map[string]sdk.LicenseEntitlement{}
			if scenario == "drifted" {
				value, err := sdk.BooleanLicenseValue(false)
				require.NoError(t, err)
				held[VouchersSlug] = sdk.LicenseEntitlement{EntitlementSlug: ptrTo(VouchersSlug), Value: value}
				fake.grantsOf("sold").put(VouchersSlug, map[string]any{
					"entitlementSlug": VouchersSlug, "value": map[string]any{"type": "boolean", "value": false},
				})
			}
			err := setGrant(t.Context(), client, "sold", held, LicenseGrant{EntitlementSlug: VouchersSlug, IsBoolean: true, Enabled: true})
			require.Error(t, err)
			if scenario == "missing" {
				assert.Empty(t, held)
				assert.Nil(t, fake.grantsOf("sold").rows[VouchersSlug])
			} else {
				value, err := held[VouchersSlug].Value.AsBooleanEntitlementValue()
				require.NoError(t, err)
				assert.False(t, value.Value)
				assert.Equal(t, map[string]any{"type": "boolean", "value": false}, fake.grantsOf("sold").rows[VouchersSlug]["value"])
			}
		})
	}
}
