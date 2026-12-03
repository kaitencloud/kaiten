package kbkbootstrap

import (
	"testing"

	"github.com/kaitencloud/kaiten/api/pkg/dogfooding"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Only the vendor's two licences grant everything without limit by construction. A
// commercial tier spells each unlimited quota out, so a new tier cannot become
// unlimited across the board by forgetting to fill in its quotas.
func TestOnlyTheVendorsLicencesAreUnlimited(t *testing.T) {
	t.Parallel()

	for _, license := range Licenses() {
		if license.Unlimited {
			assert.Contains(t, []string{BetaTesterLicenseSlug, KaitenLicenseSlug}, license.Slug, "license %q is unlimited", license.Slug)
		}
	}
}

// Core picks for us if nobody picks, and picks nothing if two licences claim it. The
// Kaiten licence is never the one: an instance nobody assigned a licence to is a
// customer's, not the vendor's.
func TestExactlyOneLicenceIsDefaultAndItIsNotKaitens(t *testing.T) {
	t.Parallel()

	require.NoError(t, validateLicenseSet(licenses, catalog))

	defaults := []string{}
	for _, license := range Licenses() {
		if license.IsDefault {
			defaults = append(defaults, license.Slug)
		}
	}
	assert.Equal(t, []string{BetaTesterLicenseSlug}, defaults)
}

// Every catalog entry is granted, on every licence. An ungranted entitlement cannot
// have its limit verified, and a failed verification is a 503 on the create rather
// than a create that quietly goes through unmetered.
func TestEveryLicenceGrantsTheBootstrapManagedCatalog(t *testing.T) {
	t.Parallel()

	for _, license := range Licenses() {
		grants, err := license.Grants(Catalog())
		require.NoError(t, err)
		managed := []Entitlement{}
		for _, entitlement := range Catalog() {
			if entitlement.Slug != VouchersSlug && entitlement.Slug != AddonsSlug {
				managed = append(managed, entitlement)
			}
		}
		require.Len(t, grants, len(managed))

		for index, grant := range grants {
			entitlement := managed[index]
			assert.Equal(t, entitlement.Slug, grant.EntitlementSlug, "grants must follow catalog order")
			assert.Equal(t, entitlement.IsConfig, grant.IsConfig,
				"grant for %q disagrees with the entitlement's own type", entitlement.Slug)
		}
	}
}

// "All enabled, unlimited": every counter at the unlimited sentinel, every contract
// term stated.
func TestTheVendorsLicencesGrantEverythingWithoutLimit(t *testing.T) {
	t.Parallel()

	for _, slug := range []string{BetaTesterLicenseSlug, KaitenLicenseSlug} {
		license := licenseBySlug(t, slug)
		grants, err := license.Grants(Catalog())
		require.NoError(t, err)

		for _, grant := range grants {
			if grant.IsConfig {
				assert.NotEmpty(t, grant.Config, "%q states no %q", slug, grant.EntitlementSlug)
				continue
			}
			if grant.IsBoolean {
				assert.True(t, grant.Enabled, "%q leaves out the capability %q", slug, grant.EntitlementSlug)
				continue
			}
			assert.Equal(t, unlimitedThreshold, grant.Threshold, "%q limits %q", slug, grant.EntitlementSlug)
		}
	}
}

// The value each contract term carries is what the catalog says its schema is, so a
// typo here is a term nothing reading it understands.
func TestContractTermsUseTheCatalogsVocabulary(t *testing.T) {
	t.Parallel()

	tiers := []string{"community", "standard", "priority", "pilot"}
	channels := []string{"github-discord", "email-slack", "shared-slack", "csm", "tam"}
	hours := []string{"business", "24x7"}
	targets := []string{"best-effort", "custom-msa"}

	for _, license := range Licenses() {
		days, ok := license.Contract[AuditRetentionSlug]["days"].(int)
		assert.True(t, ok && days > 0, "%q: audit retention must be a positive number of days", license.Slug)

		support := license.Contract[SupportTierSlug]
		assert.Contains(t, tiers, support["tier"], "%q: support tier", license.Slug)
		assert.Contains(t, channels, support["channel"], "%q: support channel", license.Slug)
		assert.Contains(t, hours, support["hours"], "%q: support hours", license.Slug)

		target := license.Contract[SLAUptimeSlug]["target"]
		if _, numeric := target.(float64); !numeric {
			assert.Contains(t, targets, target, "%q: uptime target", license.Slug)
		}
	}
}

func everyContractTerm() Contract {
	return Contract{
		AuditRetentionSlug:        {"days": 30},
		SupportTierSlug:           {"tier": "community", "channel": "github-discord", "hours": "business"},
		SLAUptimeSlug:             {"target": "best-effort"},
		UsageHistoryRetentionSlug: {"months": 3},
	}
}

// visibleGatedQuotas is the part of dogfooding.GatedEntitlementSlugs a metered
// licence chooses a value for: the hidden gated counters are unlimited everywhere.
func visibleGatedQuotas() map[string]float64 {
	visible := map[string]bool{}
	for _, entitlement := range Catalog() {
		visible[entitlement.Slug] = entitlement.IsUserFacing
	}

	quotas := map[string]float64{}
	for _, slug := range dogfooding.GatedEntitlementSlugs {
		if visible[slug] {
			quotas[slug] = 10
		}
	}

	return quotas
}

// meteredLicense is unused by the declared set, so its behaviour is only visible
// here -- and it is exactly the path a real licence will take the day one is added,
// which is when a mistake in it would be most expensive.
func TestMeteredLicenceResolvesQuotasAndTerms(t *testing.T) {
	t.Parallel()

	license := meteredLicense("Starter", "starter", "A limited licence", communityLicenseType, visibleGatedQuotas(), everyContractTerm())

	grants, err := license.Grants(Catalog())
	require.NoError(t, err)

	for _, grant := range grants {
		entitlement := Catalog()[0]
		for _, candidate := range Catalog() {
			if candidate.Slug == grant.EntitlementSlug {
				entitlement = candidate
			}
		}

		switch {
		case grant.IsBoolean:
			// A metered licence includes only the capabilities it lists, none here.
			assert.False(t, grant.Enabled, "capability %q granted by omission", grant.EntitlementSlug)
		case grant.IsConfig:
			assert.Equal(t, everyContractTerm()[grant.EntitlementSlug], grant.Config)
		case visibleGatedQuotas()[grant.EntitlementSlug] != 0:
			assert.InDelta(t, 10.0, grant.Threshold, 0, "gated quota %q", grant.EntitlementSlug)
		case !entitlement.IsUserFacing:
			// Hidden counters are unlimited on every licence, by definition.
			assert.Equal(t, unlimitedThreshold, grant.Threshold, "hidden %q", grant.EntitlementSlug)
		}
	}
}

func TestLicenceValidationRejects(t *testing.T) {
	t.Parallel()

	withQuota := func(slug string, threshold float64) map[string]float64 {
		quotas := visibleGatedQuotas()
		quotas[slug] = threshold
		return quotas
	}
	withoutTerm := func(slug string) Contract {
		contract := everyContractTerm()
		delete(contract, slug)
		return contract
	}

	tests := []struct {
		name    string
		license License
		wantErr string
	}{
		{
			name: "an unlimited licence that also declares quotas",
			license: License{
				Name: "X", Slug: "x", Description: "d", Type: communityLicenseType, VersionName: "v1",
				Unlimited: true, Quotas: visibleGatedQuotas(), Contract: everyContractTerm(),
			},
			wantErr: "would be ignored",
		},
		{
			// The 503 this whole guard exists for.
			name: "a metered licence missing a gated quota",
			license: func() License {
				quotas := visibleGatedQuotas()
				delete(quotas, CustomerSlug)
				return meteredLicense("X", "x", "d", communityLicenseType, quotas, everyContractTerm())
			}(),
			wantErr: "fail closed with a 503",
		},
		{
			name:    "a negative quota that is not the unlimited sentinel",
			license: meteredLicense("X", "x", "d", communityLicenseType, withQuota(CustomerSlug, -5), everyContractTerm()),
			wantErr: "neither a limit nor the unlimited sentinel",
		},
		{
			name:    "a quota on a contract term",
			license: meteredLicense("X", "x", "d", communityLicenseType, withQuota(SupportTierSlug, 5), everyContractTerm()),
			wantErr: "give it a value under Contract instead",
		},
		{
			name:    "a quota on a hidden counter",
			license: meteredLicense("X", "x", "d", communityLicenseType, withQuota(ComponentSlug, 5), everyContractTerm()),
			wantErr: "unlimited on every license",
		},
		{
			name: "a term on a counter",
			license: meteredLicense("X", "x", "d", communityLicenseType, visibleGatedQuotas(), Contract{
				AuditRetentionSlug: {"days": 30}, SupportTierSlug: {"tier": "pilot"}, SLAUptimeSlug: {"target": "best-effort"},
				CustomerSlug: {"days": 1},
			}),
			wantErr: "give it a threshold under Quotas instead",
		},
		{
			name:    "a licence that states no support tier",
			license: meteredLicense("X", "x", "d", communityLicenseType, visibleGatedQuotas(), withoutTerm(SupportTierSlug)),
			wantErr: "every license states its terms",
		},
		{
			name:    "an unlimited licence that states no terms",
			license: unlimitedLicense("X", "x", "d", false, nil),
			wantErr: "every license states its terms",
		},
		{
			name:    "a numeric quota on a capability",
			license: meteredLicense("X", "x", "d", communityLicenseType, withQuota(BillingSlug, 1), everyContractTerm()),
			wantErr: "list it under Features instead",
		},
		{
			name: "a capability the catalog does not have",
			license: func() License {
				l := meteredLicense("X", "x", "d", communityLicenseType, visibleGatedQuotas(), everyContractTerm())
				l.Features = map[string]bool{"not-a-slug": true}
				return l
			}(),
			wantErr: "not in the entitlement catalog",
		},
		{
			name: "a quota listed as a capability",
			license: func() License {
				l := meteredLicense("X", "x", "d", communityLicenseType, visibleGatedQuotas(), everyContractTerm())
				l.Features = map[string]bool{CustomerSlug: true}
				return l
			}(),
			wantErr: "which is not a capability",
		},
		{
			name:    "a quota on an entitlement the catalog does not have",
			license: meteredLicense("X", "x", "d", communityLicenseType, withQuota("not-a-slug", 1), everyContractTerm()),
			wantErr: "not in the entitlement catalog",
		},
		{
			name:    "a licence with no description, which Core's create body requires",
			license: License{Name: "X", Slug: "x", Type: communityLicenseType, VersionName: "v1", Unlimited: true},
			wantErr: "required by Core's create body",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			_, err := tc.license.Grants(Catalog())
			require.Error(t, err)
			assert.Contains(t, err.Error(), tc.wantErr)
		})
	}
}

func TestLicenceSetValidationRejects(t *testing.T) {
	t.Parallel()

	// Each subtest takes its own copy: License is a value type, and a closure
	// mutating one shared across parallel subtests is a race, not a fixture.
	beta := func() License { return licenseBySlug(t, BetaTesterLicenseSlug) }
	kaiten := func() License { return licenseBySlug(t, KaitenLicenseSlug) }

	t.Run("no licence at all", func(t *testing.T) {
		t.Parallel()
		assert.ErrorContains(t, validateLicenseSet(nil, catalog), "no licenses declared")
	})

	t.Run("two defaults", func(t *testing.T) {
		t.Parallel()
		second := kaiten()
		second.IsDefault = true
		assert.ErrorContains(t, validateLicenseSet([]License{beta(), second}, catalog), "exactly one license must be the default")
	})

	t.Run("no default", func(t *testing.T) {
		t.Parallel()
		only := beta()
		only.IsDefault = false
		assert.ErrorContains(t, validateLicenseSet([]License{only, kaiten()}, catalog), "exactly one license must be the default")
	})

	t.Run("the same slug twice", func(t *testing.T) {
		t.Parallel()
		assert.ErrorContains(t, validateLicenseSet([]License{beta(), beta(), kaiten()}, catalog), "declared twice")
	})

	// The vendor's organization is registered on it, so a set without it fails
	// bootstrap rather than the registration that comes after.
	t.Run("no Kaiten licence", func(t *testing.T) {
		t.Parallel()
		assert.ErrorContains(t, validateLicenseSet([]License{beta()}, catalog), "must be declared and unlimited")
	})
}

// Licenses() hands out a copy, like the other accessors: the bootstrap command
// and the tests both range over it.
func TestLicensesHandsOutACopy(t *testing.T) {
	t.Parallel()

	require.NotEmpty(t, Licenses())
	originalSlug := Licenses()[0].Slug
	Licenses()[0].Slug = "mutated"

	assert.Equal(t, originalSlug, Licenses()[0].Slug)
}

func licenseBySlug(t *testing.T, slug string) License {
	t.Helper()

	for _, license := range Licenses() {
		if license.Slug == slug {
			return license
		}
	}

	require.FailNowf(t, "no such license", "license %q is not declared", slug)

	return License{}
}
