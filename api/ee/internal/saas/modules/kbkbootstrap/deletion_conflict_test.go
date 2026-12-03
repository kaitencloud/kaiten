package kbkbootstrap

import (
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func TestConfigureDoesNotTreatGrantDeletionConflictsAsDeletedInstanceReferences(t *testing.T) {
	t.Parallel()
	for _, code := range []string{"DeleteLicenseEntitlement.MeteredByPrice", "DeleteLicenseEntitlement.BillingActive", "Unknown.Conflict"} {
		t.Run(code, func(t *testing.T) {
			fake := newCoreFake()
			client := startCoreFake(t, fake)
			configure(t, client)
			stray := BetaTesterLicenseSlug + "-v2"
			fake.licenses.put(stray, map[string]any{"id": "stray-id", "slug": stray, "familySlug": "unrelated", "name": "Unrelated licence", "type": "COMMUNITY"})
			for _, entitlement := range catalog {
				if !entitlement.IsUserFacing && !entitlement.IsBoolean && !entitlement.IsConfig {
					fake.grantsOf(stray).put(entitlement.Slug, map[string]any{"entitlementSlug": entitlement.Slug, "value": map[string]any{"type": "number", "value": unlimitedThreshold}})
				}
			}
			fake.entitlements.put("retired-counter", map[string]any{"id": "retired-id", "slug": "retired-counter", "type": "NUMBER"})
			fake.grantsOf(stray).put("retired-counter", map[string]any{"entitlementSlug": "retired-counter", "value": map[string]any{"type": "number", "value": unlimitedThreshold}})
			fake.failRoute = "DELETE /licenses/" + stray + "/entitlements/retired-counter"
			fake.failStatus, fake.failCode = http.StatusConflict, code
			fake.reset()
			err := Configure(t.Context(), client, uuid.MustParse(testPlatformOrganizationID), testZones())
			require.ErrorContains(t, err, code, "a grant conflict was silently treated as a deleted-instance reference")
		})
	}
}
