package kbkbootstrap

import (
	"testing"

	"github.com/google/uuid"
	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestVendorAssignmentDoesNotNormalizeHistoricalCrossFamilyContract(t *testing.T) {
	t.Parallel()
	fake := newCoreFake()
	fake.licenses.put(BetaTesterLicenseSlug, map[string]any{
		"id": "old-beta", "slug": BetaTesterLicenseSlug, "name": "Historical beta", "type": "COMMUNITY", "isDefault": false,
	})
	fake.licenses.put("beta-current", map[string]any{
		"id": "new-beta", "slug": "beta-current", "familySlug": BetaTesterLicenseSlug, "name": "Current beta", "type": "COMMUNITY", "isDefault": true,
	})
	fake.licenses.put(KaitenLicenseSlug, map[string]any{
		"id": "kaiten-current", "slug": KaitenLicenseSlug, "name": "Kaiten", "type": "COMMUNITY",
	})
	organization := uuid.New()
	fake.instances.put(organization.String(), map[string]any{
		"id": "platform-instance", "slug": organization.String(), "name": "Platform", "licenseId": "old-beta",
	})
	client := startCoreFake(t, fake)
	require.ErrorContains(t, assignVendorLicenses(t.Context(), client, organization), "explicitly approved cross-family transition")
	assert.Equal(t, "old-beta", fake.instances.rows[organization.String()]["licenseId"])
}

func TestVerifiedCurrentVersionRejectsUnavailableOrMismatchedIdentity(t *testing.T) {
	t.Parallel()
	published := sdk.LicenseLifecycleState("PUBLISHED")
	current := sdk.License{Id: ptrTo("current-id"), Slug: ptrTo("current"), FamilyId: ptrTo("family-id"), LifecycleState: &published}
	for _, scenario := range []string{"missing-current", "missing-family", "wrong-family", "draft", "missing-inventory", "wrong-slug"} {
		t.Run(scenario, func(t *testing.T) {
			version := current
			family := sdk.LicenseFamilyView{Id: ptrTo("family-id"), Slug: "beta-tester", CurrentVersion: &version}
			inventory := []sdk.License{current}
			switch scenario {
			case "missing-current":
				family.CurrentVersion = nil
			case "missing-family":
				family.Id = nil
			case "wrong-family":
				version.FamilyId = ptrTo("other-family")
			case "draft":
				version.LifecycleState = ptrTo(sdk.LicenseLifecycleState("DRAFT"))
			case "missing-inventory":
				inventory = nil
			case "wrong-slug":
				inventory[0].Slug = ptrTo("other-slug")
			}
			_, err := verifiedCurrentVersion(family, inventory)
			require.Error(t, err)
		})
	}
}

func TestConfigureRejectsUnsupportedVendorIdentityBeforeWrites(t *testing.T) {
	t.Parallel()
	for _, scenario := range []string{"foreign-family", "unsupported-type", "no-published-version"} {
		t.Run(scenario, func(t *testing.T) {
			fake := newCoreFake()
			row := map[string]any{"id": "vendor-id", "slug": BetaTesterLicenseSlug, "type": "COMMUNITY"}
			switch scenario {
			case "foreign-family":
				row["familySlug"] = "unrelated"
			case "unsupported-type":
				row["type"] = "PAID"
			case "no-published-version":
				row["lifecycleState"] = "ARCHIVED"
			}
			fake.licenses.put(BetaTesterLicenseSlug, row)
			err := Configure(t.Context(), startCoreFake(t, fake), uuid.MustParse(testPlatformOrganizationID), testZones())
			require.Error(t, err)
			assert.Empty(t, fake.writes())
		})
	}
}

// A matching successor is not evidence that every client was migrated. Core's
// frozen-version inventory includes deprecated base and scheduled prices, even
// when the instance's current licence and soft-deletion status differ.
func TestPreflightRefusesUnmigratedHistoricalReferences(t *testing.T) {
	t.Parallel()
	for _, family := range []string{BetaTesterLicenseSlug, KaitenLicenseSlug} {
		for _, status := range []string{"TRIAL", "ACTIVE", "PAST_DUE"} {
			for _, location := range []string{"base", "scheduled"} {
				t.Run(family+"/"+status+"/"+location, func(t *testing.T) {
					fake := newCoreFake()
					client := startCoreFake(t, fake)
					configure(t, client)
					oldSlug := family
					fake.licenses.rows[oldSlug]["isDefault"] = false
					newSlug := family + "-revision"
					kind := "COMMUNITY"
					fake.licenses.put(newSlug, map[string]any{"id": "revision-id", "slug": newSlug, "familySlug": family, "type": kind, "isDefault": true})
					fake.grantsOf(oldSlug).remove(EntitlementSlug)
					fake.grantsOf(newSlug).put(EntitlementSlug, map[string]any{"entitlementSlug": EntitlementSlug, "value": map[string]any{"type": "number", "value": unlimitedThreshold}})
					fake.prices[oldSlug] = []map[string]any{{"id": "old-price", "status": "DEPRECATED"}}
					fake.instances.put("unmigrated", map[string]any{"id": "unmigrated-id", "slug": "unmigrated", "name": "Synthetic subscriber", "licenseId": "revision-id", "deleted": true})
					billing := map[string]any{"status": status, "basePrice": map[string]any{"id": "old-price"}}
					if location == "scheduled" {
						billing["basePrice"] = map[string]any{"id": "other-price"}
						billing["scheduledChange"] = map[string]any{"price": map[string]any{"id": "old-price"}}
					}
					fake.subscriptions["unmigrated"] = billing
					fake.reset()
					err := Configure(t.Context(), client, uuid.MustParse(testPlatformOrganizationID), testZones())
					require.ErrorContains(t, err, "billed version")
					assert.ErrorContains(t, err, oldSlug)
					assert.Empty(t, fake.writes(), "historical blocker followed writes")
				})
			}
		}
	}
}

func TestConfigureCreatesVendorInstanceOnCurrentKaitenVersion(t *testing.T) {
	t.Parallel()
	fake := newCoreFake()
	fake.licenses.put("kaiten-revision", map[string]any{"id": "revision-id", "slug": "kaiten-revision", "familySlug": KaitenLicenseSlug, "type": "COMMUNITY"})
	configure(t, startCoreFake(t, fake))
	assert.Equal(t, "revision-id", fake.instances.rows[testPlatformOrganizationID]["licenseId"])
	assert.Nil(t, fake.licenses.rows[KaitenLicenseSlug], "original version was recreated")
}

func TestConfigureLeavesMatchingBilledHistoricalVendorGrantsUntouched(t *testing.T) {
	t.Parallel()
	fake := newCoreFake()
	client := startCoreFake(t, fake)
	configure(t, client)
	fake.licenses.rows[BetaTesterLicenseSlug]["isDefault"] = false
	fake.licenses.put("beta-revision", map[string]any{"id": "revision-id", "slug": "beta-revision", "familySlug": BetaTesterLicenseSlug, "type": "COMMUNITY", "isDefault": true})
	// Historic economics need not match today's declaration. No historical
	// grant convergence may overwrite them or fill an unbilled missing counter.
	fake.grantsOf(BetaTesterLicenseSlug).rows[CustomerSlug]["value"] = map[string]any{"type": "number", "value": float64(37)}
	fake.prices[BetaTesterLicenseSlug] = []map[string]any{{"id": "historical-price", "status": "DEPRECATED", "unitAmountDecimal": "123.456"}}
	fake.instances.put("payer", map[string]any{"id": "payer-id", "slug": "payer", "name": "Synthetic payer", "licenseId": "revision-id"})
	fake.subscriptions["payer"] = map[string]any{"status": "ACTIVE", "basePrice": map[string]any{"id": "historical-price"}}
	fake.reset()
	configure(t, client)
	assert.Equal(t, "123.456", fake.prices[BetaTesterLicenseSlug][0]["unitAmountDecimal"])
	assert.Equal(t, map[string]any{"type": "number", "value": float64(37)}, fake.grantsOf(BetaTesterLicenseSlug).rows[CustomerSlug]["value"])
	for _, write := range fake.writes() {
		assert.NotContains(t, write, "/licenses/"+BetaTesterLicenseSlug+"/", "historical grants or prices changed")
	}
}

func TestFleetAndLocalFixtureResolveVendorFamilySuccessors(t *testing.T) {
	t.Parallel()
	for _, scenario := range []string{"fleet", "local-fixture"} {
		t.Run(scenario, func(t *testing.T) {
			fake := newCoreFake()
			fake.licenses.put("beta-revision", map[string]any{"id": "revision-id", "slug": "beta-revision", "familySlug": BetaTesterLicenseSlug, "type": "COMMUNITY"})
			client := startCoreFake(t, fake)
			if scenario == "fleet" {
				result, err := RegisterFleetInstance(t.Context(), client, minimalRegistration(), nil)
				require.NoError(t, err)
				assert.Equal(t, "beta-revision", result.LicenseSlug)
			} else {
				require.NoError(t, SeedLocalFixture(t.Context(), client, &fakeEnsurer{}))
			}
			bodies := fake.bodiesFor("POST", "/instances")
			require.NotEmpty(t, bodies)
			for _, body := range bodies {
				assert.Equal(t, "revision-id", body["licenseId"])
			}
			assert.Nil(t, fake.licenses.rows[BetaTesterLicenseSlug])
		})
	}
}

func TestCurrentVendorContractDriftIsRejectedEvenWithMissingCapabilities(t *testing.T) {
	t.Parallel()
	for _, slug := range []string{CustomerSlug, SupportTierSlug, ConnectorStripeSlug} {
		t.Run(slug, func(t *testing.T) {
			fake := newCoreFake()
			client := startCoreFake(t, fake)
			configure(t, client)
			var value map[string]any
			switch slug {
			case CustomerSlug:
				value = map[string]any{"type": "number", "value": float64(3)}
			case SupportTierSlug:
				value = map[string]any{"type": "object", "value": map[string]any{"tier": "negotiated"}}
			case ConnectorStripeSlug:
				value = map[string]any{"type": "boolean", "value": false}
			}
			fake.grantsOf(KaitenLicenseSlug).rows[slug]["value"] = value
			fake.grantsOf(KaitenLicenseSlug).remove(VouchersSlug)
			fake.reset()
			err := Configure(t.Context(), client, uuid.MustParse(testPlatformOrganizationID), testZones())
			require.ErrorContains(t, err, "unsupported grant drift")
			assert.Empty(t, fake.writes())
			assert.Equal(t, value, fake.grantsOf(KaitenLicenseSlug).rows[slug]["value"])
		})
	}
}

func TestConfigureRefusesCatalogRetirementOfHistoricalVendorGrants(t *testing.T) {
	t.Parallel()
	fake := newCoreFake()
	client := startCoreFake(t, fake)
	configure(t, client)
	fake.licenses.put("historical", map[string]any{"id": "historical-id", "slug": "historical", "familySlug": BetaTesterLicenseSlug, "type": "COMMUNITY"})
	fake.entitlements.put("retired-term", map[string]any{"id": "term-id", "slug": "retired-term", "type": "CONFIG"})
	fake.grantsOf("historical").put("retired-term", map[string]any{"entitlementSlug": "retired-term", "value": map[string]any{"type": "object", "value": map[string]any{"term": "preserved"}}})
	fake.reset()
	err := Configure(t.Context(), client, uuid.MustParse(testPlatformOrganizationID), testZones())
	require.ErrorContains(t, err, "historical grant")
	assert.Empty(t, fake.writes())
	require.NotNil(t, fake.grantsOf("historical").rows["retired-term"])
}

func TestHistoricalCommercialContractIsNotBackfilled(t *testing.T) {
	t.Parallel()
	fake := newCoreFake()
	client := startCoreFake(t, fake)
	configure(t, client)
	fake.licenses.put("offer-old", map[string]any{"id": "offer-old-id", "slug": "offer-old", "familySlug": "offer", "type": "PAID", "isDefault": false})
	fake.licenses.put("offer-current", map[string]any{"id": "offer-current-id", "slug": "offer-current", "familySlug": "offer", "type": "PAID", "isDefault": true})
	for _, slug := range []string{"offer-old", "offer-current"} {
		for _, capability := range []string{BillingSlug, ConnectorStripeSlug} {
			fake.grantsOf(slug).put(capability, map[string]any{"entitlementSlug": capability, "value": map[string]any{"type": "boolean", "value": true}})
		}
	}
	fake.reset()
	require.NoError(t, Configure(t.Context(), client, uuid.MustParse(testPlatformOrganizationID), testZones()))
	for _, write := range fake.writes() {
		assert.NotContains(t, write, "/licenses/offer-old/", "historical commercial grants changed")
	}
	require.Len(t, fake.grantsOf("offer-old").rows, 2, "historical missing counters must remain missing")
	for _, capability := range []string{BillingSlug, ConnectorStripeSlug} {
		assert.Equal(t, map[string]any{"type": "boolean", "value": true}, fake.grantsOf("offer-current").rows[capability]["value"], "existing current grant changed")
	}
}

func TestCatalogRetirementCannotDeleteHistoricalCommercialTerm(t *testing.T) {
	t.Parallel()
	fake := newCoreFake()
	client := startCoreFake(t, fake)
	configure(t, client)
	fake.licenses.put("offer-old", map[string]any{"id": "offer-old-id", "slug": "offer-old", "familySlug": "offer", "type": "PAID", "isDefault": false})
	fake.licenses.put("offer-current", map[string]any{"id": "offer-current-id", "slug": "offer-current", "familySlug": "offer", "type": "PAID", "isDefault": true})
	fake.entitlements.put("negotiated-term", map[string]any{"id": "term-id", "slug": "negotiated-term", "type": "CONFIG"})
	value := map[string]any{"type": "object", "value": map[string]any{"term": "keep"}}
	fake.grantsOf("offer-old").put("negotiated-term", map[string]any{"entitlementSlug": "negotiated-term", "value": value})
	fake.reset()
	err := Configure(t.Context(), client, uuid.MustParse(testPlatformOrganizationID), testZones())
	require.ErrorContains(t, err, "historical")
	assert.Empty(t, fake.writes())
	assert.Equal(t, value, fake.grantsOf("offer-old").rows["negotiated-term"]["value"])
}

func TestVendorAssignmentDoesNotReplaceAnAdoptedCommercialContract(t *testing.T) {
	t.Parallel()
	for _, state := range []string{"unsubscribed", "CANCELED"} {
		t.Run(state, func(t *testing.T) {
			fake := newCoreFake()
			client := startCoreFake(t, fake)
			configure(t, client)
			fake.licenses.put("offer-old", map[string]any{"id": "offer-old-id", "slug": "offer-old", "familySlug": "offer", "type": "PAID", "isDefault": false})
			fake.licenses.put("offer-current", map[string]any{"id": "offer-current-id", "slug": "offer-current", "familySlug": "offer", "type": "PAID", "isDefault": true})
			fake.instances.rows[testPlatformOrganizationID]["licenseId"] = "offer-old-id"
			if state == "CANCELED" {
				fake.subscriptions[testPlatformOrganizationID] = map[string]any{"status": "CANCELED"}
			}
			fake.reset()
			require.ErrorContains(t, assignVendorLicenses(t.Context(), client, uuid.MustParse(testPlatformOrganizationID)), "explicitly approved")
			assert.Empty(t, fake.writes())
			assert.Equal(t, "offer-old-id", fake.instances.rows[testPlatformOrganizationID]["licenseId"])
		})
	}
}

func TestCatalogRecreationIsPreflightedEvenWhenBilledGrantsMatch(t *testing.T) {
	t.Parallel()
	for _, state := range []string{"TRIAL", "ACTIVE", "PAST_DUE"} {
		t.Run(state, func(t *testing.T) {
			fake := newCoreFake()
			client := startCoreFake(t, fake)
			configure(t, client)
			var recreated string
			for _, entitlement := range catalog {
				if entitlement.Monthly {
					recreated = entitlement.Slug
					break
				}
			}
			require.NotEmpty(t, recreated)
			delete(fake.entitlements.rows[recreated], "resetPeriod")
			fake.prices[BetaTesterLicenseSlug] = []map[string]any{{"id": "billed-price", "status": "DEPRECATED"}}
			fake.instances.put("payer", map[string]any{"id": "payer-id", "slug": "payer", "name": "Payer", "licenseId": "other-version", "deleted": true})
			fake.subscriptions["payer"] = map[string]any{"status": state, "basePrice": map[string]any{"id": "billed-price"}}
			fake.reset()
			err := Configure(t.Context(), client, uuid.MustParse(testPlatformOrganizationID), testZones())
			require.ErrorContains(t, err, "billed version")
			assert.Empty(t, fake.writes(), "catalog-induced deletion must be refused before zone/group writes")
			require.NotNil(t, fake.grantsOf(BetaTesterLicenseSlug).rows[recreated])
		})
	}
}
