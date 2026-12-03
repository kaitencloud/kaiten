package kbkbootstrap

import (
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestVendorDeclarationsLeaveVouchersAndAddonsUngranted(t *testing.T) {
	t.Parallel()
	for _, license := range Licenses() {
		grants, err := license.Grants(Catalog())
		require.NoError(t, err)
		for _, grant := range grants {
			assert.NotEqual(t, VouchersSlug, grant.EntitlementSlug)
			assert.NotEqual(t, AddonsSlug, grant.EntitlementSlug)
		}
	}
}

func TestConfigureCreatesCapabilitiesWithoutGrantingThem(t *testing.T) {
	t.Parallel()
	fake := newCoreFake()
	client := startCoreFake(t, fake)
	configure(t, client)
	for _, slug := range []string{VouchersSlug, AddonsSlug} {
		fake.entitlements.remove(slug)
	}
	ids := map[string]any{}
	for _, license := range Licenses() {
		ids[license.Slug] = fake.licenses.rows[license.Slug]["id"]
	}
	instanceID := fake.instances.rows[testPlatformOrganizationID]["id"]
	fake.reset()
	configure(t, client)
	for _, slug := range []string{VouchersSlug, AddonsSlug} {
		require.NotNil(t, fake.entitlements.rows[slug])
		assert.Equal(t, "BOOLEAN", fake.entitlements.rows[slug]["type"])
		for _, license := range Licenses() {
			assert.Nil(t, fake.grantsOf(license.Slug).rows[slug], "bootstrap must not enable the capability")
			assert.Equal(t, ids[license.Slug], fake.licenses.rows[license.Slug]["id"])
		}
	}
	assert.Equal(t, instanceID, fake.instances.rows[testPlatformOrganizationID]["id"])
	for _, write := range fake.writes() {
		assert.False(t, strings.HasPrefix(write, "DELETE "))
		assert.NotContains(t, write, "/instances/")
	}
	fake.reset()
	configure(t, client)
	for _, write := range fake.writes() {
		assert.NotContains(t, write, "/entitlements", "idempotent run rewrote catalogue/grants")
	}
}

func TestConfigurePreservesManuallyAssignedCapabilities(t *testing.T) {
	t.Parallel()
	for _, licence := range []string{BetaTesterLicenseSlug, KaitenLicenseSlug} {
		for _, enabled := range []bool{false, true} {
			t.Run(licence+map[bool]string{false: "/disabled", true: "/enabled"}[enabled], func(t *testing.T) {
				fake := newCoreFake()
				client := startCoreFake(t, fake)
				configure(t, client)
				for _, slug := range []string{VouchersSlug, AddonsSlug} {
					fake.grantsOf(licence).put(slug, map[string]any{"entitlementSlug": slug, "value": map[string]any{"type": "boolean", "value": enabled}})
				}
				fake.prices[licence] = []map[string]any{{"id": "frozen-price", "status": "ACTIVE"}}
				fake.subscriptions[testPlatformOrganizationID] = map[string]any{"status": "ACTIVE", "basePrice": map[string]any{"id": "frozen-price"}}
				fake.failRoute, fake.failStatus = "GET /licenses/"+licence+"/prices", 503
				fake.reset()
				configure(t, client)
				for _, slug := range []string{VouchersSlug, AddonsSlug} {
					assert.Equal(t, map[string]any{"type": "boolean", "value": enabled}, fake.grantsOf(licence).rows[slug]["value"])
				}
				assert.Empty(t, fake.bodiesFor("GET", "/licenses/"+licence+"/prices"))
				for _, write := range fake.writes() {
					assert.NotContains(t, write, "/entitlements", "manual grants were overwritten")
				}
			})
		}
	}
}

func TestConfigureRefusesRecreationOfManuallyManagedCapability(t *testing.T) {
	t.Parallel()
	fake := newCoreFake()
	client := startCoreFake(t, fake)
	configure(t, client)
	fake.entitlements.rows[VouchersSlug]["type"] = "NUMBER"
	fake.grantsOf(BetaTesterLicenseSlug).put(VouchersSlug, map[string]any{"entitlementSlug": VouchersSlug, "value": map[string]any{"type": "number", "value": float64(1)}})
	fake.reset()
	err := Configure(t.Context(), client, uuid.MustParse(testPlatformOrganizationID), testZones())
	require.ErrorContains(t, err, "manually managed capability")
	assert.Empty(t, fake.writes())
}

func TestHistoricalMissingManualCapabilitiesDoNotBlockBootstrap(t *testing.T) {
	t.Parallel()
	fake := newCoreFake()
	client := startCoreFake(t, fake)
	configure(t, client)
	fake.licenses.rows[BetaTesterLicenseSlug]["isDefault"] = false
	fake.licenses.put("beta-current", map[string]any{"id": "current-id", "slug": "beta-current", "familySlug": BetaTesterLicenseSlug, "type": "COMMUNITY", "isDefault": true})
	fake.prices[BetaTesterLicenseSlug] = []map[string]any{{"id": "old-price", "status": "DEPRECATED"}}
	fake.subscriptions[testPlatformOrganizationID] = map[string]any{"status": "ACTIVE", "basePrice": map[string]any{"id": "old-price"}}
	fake.failRoute, fake.failStatus = "GET /licenses/"+BetaTesterLicenseSlug+"/prices", 503
	fake.reset()
	configure(t, client)
	for _, licence := range []string{BetaTesterLicenseSlug, "beta-current"} {
		for _, capability := range []string{VouchersSlug, AddonsSlug} {
			assert.Nil(t, fake.grantsOf(licence).rows[capability], "bootstrap granted a manual capability")
		}
	}
	assert.Empty(t, fake.bodiesFor("GET", "/licenses/"+BetaTesterLicenseSlug+"/prices"), "missing manual grants triggered billed migration preflight")
}
