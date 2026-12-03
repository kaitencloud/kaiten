package kbkbootstrap

import (
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Mirror Core's VersionIsBilled guard in the fake, using prices rather than an
// instance's current licence ID. A live scheduled target freezes its version too.
func (f *coreFake) versionIsBilled(slug string) bool {
	for _, billing := range f.subscriptions {
		switch billing["status"] {
		case "TRIAL", "ACTIVE", "PAST_DUE":
		default:
			continue
		}
		base, _ := billing["basePrice"].(map[string]any)
		scheduled, _ := billing["scheduledChange"].(map[string]any)
		price, _ := scheduled["price"].(map[string]any)
		for _, held := range f.prices[slug] {
			if held["id"] != nil && (held["id"] == base["id"] || held["id"] == price["id"]) {
				return true
			}
		}
	}
	return false
}

func pricedBootstrapFixture(t *testing.T) (*coreFake, func() error) {
	t.Helper()
	fake := newCoreFake()
	client := startCoreFake(t, fake)
	configure(t, client)
	for _, slug := range []string{BillingSlug, ConnectorStripeSlug} {
		fake.grantsOf(BetaTesterLicenseSlug).remove(slug)
	}
	fake.prices[BetaTesterLicenseSlug] = []map[string]any{{"id": "selected-price", "status": "DEPRECATED"}}
	fake.instances.put("payer", map[string]any{
		"id": "payer-id", "slug": "payer", "name": "Subscriber", "customerId": "customer-id",
		"licenseId": "another-version-id", // Read authoritative base/scheduled prices, not this.
		"deleted":   true,
	})
	fake.subscriptions["payer"] = map[string]any{
		"status": "ACTIVE", "basePrice": map[string]any{"id": "selected-price"},
	}
	fake.reset()
	return fake, func() error {
		return Configure(t.Context(), client, uuid.MustParse(testPlatformOrganizationID), testZones())
	}
}

func TestVendorPreflightRefusesMissingAndDriftedBilledGrantsBeforeWrites(t *testing.T) {
	t.Parallel()
	for _, status := range []string{"TRIAL", "ACTIVE", "PAST_DUE"} {
		for _, location := range []string{"base", "scheduled"} {
			for _, held := range []string{"missing", "drifted", "matching"} {
				t.Run(status+"/"+location+"/"+held, func(t *testing.T) {
					fake, run := pricedBootstrapFixture(t)
					fake.subscriptions["payer"]["status"] = status
					if location == "scheduled" {
						fake.subscriptions["payer"]["basePrice"] = map[string]any{"id": "unselected-price"}
						fake.subscriptions["payer"]["scheduledChange"] = map[string]any{
							"licenseSlug": "not-used-to-infer-billing", "price": map[string]any{"id": "selected-price"},
						}
					}
					if held != "missing" {
						for _, slug := range []string{BillingSlug, ConnectorStripeSlug} {
							fake.grantsOf(BetaTesterLicenseSlug).put(slug, map[string]any{
								"entitlementSlug": slug, "value": map[string]any{"type": "boolean", "value": held == "matching"},
							})
						}
					}
					err := run()
					fake.mu.Lock()
					for _, request := range fake.requests {
						if request.path == "/licenses/"+BetaTesterLicenseSlug+"/prices" {
							assert.Empty(t, request.query, "deprecated prices were filtered out")
						}
					}
					fake.mu.Unlock()
					if held == "matching" {
						require.NoError(t, err)
						for _, write := range fake.writes() {
							assert.NotContains(t, write, "/licenses/sold/", "matching vendor contract was changed")
						}
						return
					}
					if held == "drifted" {
						require.ErrorContains(t, err, "unsupported grant drift")
					} else {
						require.ErrorContains(t, err, "billed version")
						assert.ErrorContains(t, err, "explicitly migrate")
					}
					assert.Empty(t, fake.writes(), "billed refusal followed configuration writes")
					for _, slug := range []string{BillingSlug, ConnectorStripeSlug} {
						if held == "missing" {
							assert.Nil(t, fake.grantsOf(BetaTesterLicenseSlug).rows[slug])
						} else {
							assert.Equal(t, map[string]any{"type": "boolean", "value": false}, fake.grantsOf(BetaTesterLicenseSlug).rows[slug]["value"])
						}
					}
				})
			}
		}
	}
}

func TestVendorPreflightAllowsUnbilledAndAlreadyMatchingVersions(t *testing.T) {
	t.Parallel()
	for _, status := range []string{"CANCELED", "INCOMPLETE", "unsubscribed", "matching"} {
		t.Run(status, func(t *testing.T) {
			fake, run := pricedBootstrapFixture(t)
			fake.subscriptions["payer"]["status"] = status
			if status == "unsubscribed" {
				delete(fake.subscriptions, "payer")
			}
			if status == "matching" {
				fake.subscriptions["payer"]["status"] = "ACTIVE"
				for _, slug := range []string{BillingSlug, ConnectorStripeSlug} {
					fake.grantsOf(BetaTesterLicenseSlug).put(slug, map[string]any{
						"entitlementSlug": slug, "value": map[string]any{"type": "boolean", "value": true},
					})
				}
				fake.failRoute, fake.failStatus = "GET /licenses/"+BetaTesterLicenseSlug+"/prices", 503
			}
			require.NoError(t, run())
			for _, slug := range []string{BillingSlug, ConnectorStripeSlug} {
				assert.Equal(t, map[string]any{"type": "boolean", "value": true}, fake.grantsOf(BetaTesterLicenseSlug).rows[slug]["value"])
			}
			if status == "matching" {
				assert.Empty(t, fake.bodiesFor("GET", "/licenses/"+BetaTesterLicenseSlug+"/prices"))
			}
		})
	}
}

func TestVendorPreflightIncludesMissingImplicitHiddenCounterGrants(t *testing.T) {
	t.Parallel()
	fake, run := pricedBootstrapFixture(t)
	for _, slug := range []string{BillingSlug, ConnectorStripeSlug} {
		fake.grantsOf(BetaTesterLicenseSlug).put(slug, map[string]any{
			"entitlementSlug": slug, "value": map[string]any{"type": "boolean", "value": true},
		})
	}
	fake.grantsOf(BetaTesterLicenseSlug).remove(EntitlementSlug)
	require.ErrorContains(t, run(), "billed version")
	assert.Empty(t, fake.writes(), "the implicit hidden-counter backfill failed after configuration writes")
}

func TestPreflightPreservesUnmanagedBilledHiddenCounterGrants(t *testing.T) {
	t.Parallel()
	fake := newCoreFake()
	client := startCoreFake(t, fake)
	fake.licenses.put("unrelated", map[string]any{"id": "unrelated-id", "slug": "unrelated", "familySlug": "other"})
	configure(t, client)
	fake.grantsOf("unrelated").remove(EntitlementSlug)
	for _, slug := range []string{BillingSlug, ConnectorStripeSlug} {
		fake.entitlements.remove(slug)
		fake.grantsOf(BetaTesterLicenseSlug).remove(slug)
		fake.grantsOf(KaitenLicenseSlug).remove(slug)
	}
	fake.prices["unrelated"] = []map[string]any{{"id": "unrelated-price", "status": "DEPRECATED"}}
	fake.instances.put("payer", map[string]any{"id": "payer-id", "slug": "payer", "name": "Subscriber", "customerId": "customer-id", "licenseId": "unrelated-id"})
	fake.subscriptions["payer"] = map[string]any{"status": "ACTIVE", "basePrice": map[string]any{"id": "unrelated-price"}}
	fake.reset()
	require.ErrorContains(t, Configure(t.Context(), client, uuid.MustParse(testPlatformOrganizationID), testZones()), "billed version")
	assert.Empty(t, fake.writes(), "hidden-counter refusal followed configuration writes")
	assert.Nil(t, fake.grantsOf("unrelated").rows[EntitlementSlug])
	for _, slug := range []string{BillingSlug, ConnectorStripeSlug} {
		assert.Nil(t, fake.entitlements.rows[slug], "catalogue changed before refusal")
		assert.Nil(t, fake.grantsOf("unrelated").rows[slug], "commercial capabilities were backfilled")
	}
	for _, write := range fake.writes() {
		assert.NotContains(t, write, "/licenses/unrelated/")
	}
}

func TestPreflightIncludesDeclaredVendorGrantMutations(t *testing.T) {
	t.Parallel()
	for _, version := range []string{BetaTesterLicenseSlug, KaitenLicenseSlug} {
		for _, held := range []string{"missing", "drifted", "matching"} {
			t.Run(version+"/"+held, func(t *testing.T) {
				fake := newCoreFake()
				client := startCoreFake(t, fake)
				configure(t, client)
				for _, slug := range []string{BillingSlug, ConnectorStripeSlug} {
					switch held {
					case "missing":
						fake.entitlements.remove(slug)
						for _, vendor := range []string{BetaTesterLicenseSlug, KaitenLicenseSlug} {
							fake.grantsOf(vendor).remove(slug)
						}
					case "drifted":
						fake.grantsOf(version).rows[slug]["value"] = map[string]any{"type": "boolean", "value": false}
					}
				}
				fake.prices[version] = []map[string]any{{"id": "vendor-price", "status": "ACTIVE"}}
				fake.instances.put("payer", map[string]any{"id": "payer-id", "slug": "payer", "name": "Subscriber", "customerId": "customer-id", "licenseId": "license-" + version})
				fake.subscriptions["payer"] = map[string]any{"status": "ACTIVE", "basePrice": map[string]any{"id": "vendor-price"}}
				fake.reset()
				err := Configure(t.Context(), client, uuid.MustParse(testPlatformOrganizationID), testZones())
				if held == "matching" {
					require.NoError(t, err)
					for _, write := range fake.writes() {
						assert.NotContains(t, write, "/licenses/"+version+"/entitlements", "matching billed vendor grants changed")
					}
					return
				}
				if held == "drifted" {
					require.ErrorContains(t, err, "unsupported grant drift")
				} else {
					require.ErrorContains(t, err, "billed version")
				}
				assert.Empty(t, fake.writes(), "vendor grant blocker followed configuration writes")
				if held == "missing" {
					assert.Nil(t, fake.entitlements.rows[BillingSlug], "catalogue changed before refusal")
					assert.Nil(t, fake.entitlements.rows[ConnectorStripeSlug], "catalogue changed before refusal")
				}
			})
		}
	}
}

func TestPreflightPreservesUnmanagedUnbilledCounters(t *testing.T) {
	t.Parallel()
	fake := newCoreFake()
	client := startCoreFake(t, fake)
	fake.licenses.put("unrelated", map[string]any{"id": "unrelated-id", "slug": "unrelated", "familySlug": "other"})
	configure(t, client)
	fake.grantsOf("unrelated").remove(EntitlementSlug)
	fake.reset()
	require.NoError(t, Configure(t.Context(), client, uuid.MustParse(testPlatformOrganizationID), testZones()))
	assert.NotNil(t, fake.grantsOf("unrelated").rows[EntitlementSlug], "existing hidden-counter provisioning regressed")
	for _, slug := range []string{BillingSlug, ConnectorStripeSlug} {
		assert.Nil(t, fake.grantsOf("unrelated").rows[slug], "inventorying an unselected version granted a capability")
	}
}

func TestPreflightRefusesUnavailableBillingReadsBeforeWrites(t *testing.T) {
	t.Parallel()
	for _, code := range []string{"Billing.Disabled", "Billing.NotEntitled", "Auth.MissingScope"} {
		t.Run(code, func(t *testing.T) {
			fake, run := pricedBootstrapFixture(t)
			fake.failRoute, fake.failStatus, fake.failCode = "GET /licenses/"+BetaTesterLicenseSlug+"/prices", 403, code
			require.ErrorContains(t, run(), code)
			assert.Empty(t, fake.writes(), "an unavailable billing read was treated as an unbilled version")
		})
	}
}

func TestMatchingBootstrapGrantsDoNotRequireBillingReads(t *testing.T) {
	t.Parallel()
	fake := newCoreFake()
	client := startCoreFake(t, fake)
	configure(t, client)
	fake.failRoute, fake.failStatus, fake.failCode = "GET /licenses/"+BetaTesterLicenseSlug+"/prices", 403, "Billing.Disabled"
	fake.reset()
	require.NoError(t, Configure(t.Context(), client, uuid.MustParse(testPlatformOrganizationID), testZones()))
	assert.Empty(t, fake.bodiesFor("GET", "/licenses/"+BetaTesterLicenseSlug+"/prices"))
}

func TestVendorPreflightFailsClosedWhenBillingEvidenceIsUnavailable(t *testing.T) {
	t.Parallel()
	for _, scenario := range []string{
		"grants", "prices", "instances", "subscription", "unknown-404", "unknown-status", "base-id", "scheduled-id", "price-id",
	} {
		t.Run(scenario, func(t *testing.T) {
			fake, run := pricedBootstrapFixture(t)
			switch scenario {
			case "grants":
				fake.failRoute, fake.failStatus = "GET /licenses/"+BetaTesterLicenseSlug+"/entitlements", 503
			case "prices":
				fake.failRoute, fake.failStatus = "GET /licenses/"+BetaTesterLicenseSlug+"/prices", 503
			case "instances":
				fake.failRoute, fake.failStatus = "GET /instances", 503
			case "subscription":
				fake.failRoute, fake.failStatus = "GET /instances/payer/billing", 503
			case "unknown-404":
				fake.failRoute, fake.failStatus = "GET /instances/payer/billing", 404
			case "unknown-status":
				fake.subscriptions["payer"]["status"] = ""
			case "base-id":
				fake.subscriptions["payer"]["basePrice"] = map[string]any{}
			case "scheduled-id":
				fake.subscriptions["payer"]["basePrice"] = map[string]any{"id": "unselected-price"}
				fake.subscriptions["payer"]["scheduledChange"] = map[string]any{"price": map[string]any{}}
			case "price-id":
				fake.prices[BetaTesterLicenseSlug] = []map[string]any{{"status": "ACTIVE"}}
			}
			require.Error(t, run())
			assert.Empty(t, fake.writes(), "unavailable evidence was discovered after writes")
		})
	}
}
