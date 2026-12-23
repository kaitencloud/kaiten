package demo

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	addoncatalogue "github.com/kaitencloud/kaiten/api/internal/modules/addons/catalogue"
	customersschema "github.com/kaitencloud/kaiten/api/internal/modules/customers/schema"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/exceptions"
	entitlementschema "github.com/kaitencloud/kaiten/api/internal/modules/entitlements/schema"
	entitlementvalue "github.com/kaitencloud/kaiten/api/internal/modules/entitlements/value"
	"github.com/kaitencloud/kaiten/api/internal/modules/featureflags/schema"
	instanceschema "github.com/kaitencloud/kaiten/api/internal/modules/instances/schema"
	"github.com/kaitencloud/kaiten/api/internal/seeder/seedkit"
)

// The tests below keep the data the console's pages of 26.12 read. Each takes
// the days it seeds on as given instants, never the clock.

// seedDays are instants a seed may run at: the dataset's own day, the first
// and last moments of a month, the last day of February in a leap year, and
// the turn of a year.
var seedDays = []time.Time{
	datasetReferenceDate,
	time.Date(2026, 9, 8, 10, 30, 0, 0, time.UTC),
	time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC),
	time.Date(2026, 12, 31, 23, 59, 59, 0, time.UTC),
	time.Date(2028, 2, 29, 12, 0, 0, 0, time.UTC),
	time.Date(2027, 1, 1, 0, 0, 1, 0, time.UTC),
	time.Date(2026, 12, 24, 1, 0, 0, 0, time.FixedZone("Tokyo", 9*3600)),
}

func instanceBySlug(t *testing.T, slug string) instanceDef {
	t.Helper()
	for _, cust := range customers {
		for _, inst := range cust.Instances {
			if inst.Slug == slug {
				return inst
			}
		}
	}
	t.Fatalf("no instance %q", slug)
	return instanceDef{}
}

func TestWarningThresholdsAreOnTheCountsWorthWatching(t *testing.T) {
	var warned []string
	for _, ent := range entitlements {
		require.NoError(t, entitlementschema.ValidateWarningThresholdConfiguration(ent.Type, ent.WarningThresholdPercent), ent.Slug)
		if ent.WarningThresholdPercent == nil {
			continue
		}
		require.Nilf(t, ent.UsageSource, "%q: a combined entitlement takes no threshold", ent.Slug)
		require.Equal(t, int32(80), *ent.WarningThresholdPercent, ent.Slug)
		warned = append(warned, ent.Slug)
	}
	require.ElementsMatch(t, []string{"menu-items", "monthly-orders", "delivery-drivers", "monthly-reservations", "tables-per-location"}, warned)
}

// TestLifetimeUsageStandsWhereTheConsoleShowsIt reads each instance's lifetime
// counters the way the dashboard does -- at the limit, else past the warning
// threshold -- against what the instance is entitled to with its add-ons,
// vouchers and exceptions. Lifetime counters alone give the fleet its spread,
// so it holds on every day of the month.
func TestLifetimeUsageStandsWhereTheConsoleShowsIt(t *testing.T) {
	got := map[string]string{}
	for _, cust := range customers {
		for _, inst := range cust.Instances {
			grants := instanceGrants(t, inst)
			standing := "healthy"
			read := func(slug string, used int32) {
				ent, ok := entitlementBySlug(slug)
				require.True(t, ok, slug)
				if ent.ResetPeriod != nil || grants[slug].Value["value"] == any(entitlementvalue.UnlimitedThreshold) {
					return
				}
				limit, overage := numberGrant(t, grants[slug])
				limit += addedTo(t, inst, slug)
				switch {
				case float64(used) >= limit*(1+float64(overage)/100):
					standing = "at limit"
				case standing != "at limit" && ent.WarningThresholdPercent != nil &&
					float64(used) >= entitlementvalue.WarningBoundary(limit, *ent.WarningThresholdPercent):
					standing = "watch"
				}
			}
			for _, slug := range usageEntitlementOrder {
				read(slug, inst.UsageValues[slug].Value)
			}
			for slug, resources := range inst.ResourceUsageValues {
				for _, resource := range resources {
					read(slug, resource.Value)
				}
			}
			got[inst.Slug] = standing
		}
	}
	require.Equal(t, map[string]string{
		"sakura-tokyo-prod":    "watch",
		"sakura-tokyo-demo":    "at limit",
		"ninja-osaka-prod":     "at limit",
		"ninja-osaka-delivery": "healthy",
		"demo-restaurant-prod": "watch",
		"kappa-kyoto-prod":     "watch",
	}, got)
}

// addedTo is what inst's add-ons, vouchers and exceptions add to its License's
// grant of slug. Every one of the dataset's adds.
func addedTo(t *testing.T, inst instanceDef, slug string) float64 {
	t.Helper()
	added := 0.0
	for _, held := range inst.Addons {
		for _, grant := range addonBySlug(t, held.Slug).Grants {
			if grant.EntitlementSlug == slug {
				require.Equal(t, "ADD", grant.OverrideBehavior)
				added += float64(grant.Value["value"].(int32)) * float64(held.Quantity)
			}
		}
	}
	for _, code := range inst.Vouchers {
		for _, grant := range voucherByCode(t, code).Draft.Grants {
			if grant.EntitlementSlug == slug {
				require.Equal(t, "ADD", grant.ModifierType)
				added += parseNumber(t, *grant.ModifierValue)
			}
		}
	}
	for _, exception := range inst.Exceptions {
		if exception.EntitlementSlug == slug {
			require.Equal(t, exceptions.KindAdd, exception.Kind)
			added += parseNumber(t, exception.Value)
		}
	}
	return added
}

func parseNumber(t *testing.T, raw string) float64 {
	t.Helper()
	var n float64
	_, err := fmt.Sscanf(raw, "%g", &n)
	require.NoError(t, err)
	return n
}

func addonBySlug(t *testing.T, slug string) addonDef {
	t.Helper()
	i := slices.IndexFunc(addons, func(a addonDef) bool { return *a.Addon.Slug == slug })
	require.GreaterOrEqualf(t, i, 0, "unknown add-on %q", slug)
	return addons[i]
}

func voucherByCode(t *testing.T, code string) voucherDef {
	t.Helper()
	i := slices.IndexFunc(vouchers, func(v voucherDef) bool { return *v.Draft.Code == code })
	require.GreaterOrEqualf(t, i, 0, "unknown voucher %q", code)
	return vouchers[i]
}

// TestLicenseTermsFollowTheSeedsDay pins each term's end in days from the seed,
// whatever the day, and keeps every term one that starts before it ends and no
// later than the seed.
func TestLicenseTermsFollowTheSeedsDay(t *testing.T) {
	for _, now := range seedDays {
		ends := map[string]int{}
		for _, cust := range customers {
			for _, inst := range cust.Instances {
				start, end := inst.licenseTerm(now)
				require.Truef(t, start.Before(end), "%q: %s to %s", inst.Slug, start, end)
				require.Falsef(t, start.After(now), "%q starts after the seed", inst.Slug)
				if inst.TermEndsInDays != 0 {
					ends[inst.Slug] = int(end.Sub(now).Hours() / 24)
				} else {
					require.Equal(t, start.AddDate(1, 0, 0), end, inst.Slug)
					require.Truef(t, end.After(now.AddDate(0, 6, 0)), "%q ends within six months", inst.Slug)
				}
			}
		}
		require.Equal(t, map[string]int{
			"kappa-kyoto-prod":     12,
			"demo-restaurant-prod": 45,
			"ninja-osaka-delivery": 120,
			"sakura-tokyo-demo":    -5,
		}, ends, now)
	}
}

// monthlyOutlook is the sentence the console writes under a monthly counter, by
// its own rule: at the pace held since the month began, is the limit met before
// the reset.
func monthlyOutlook(used, limit int32, share float64) string {
	switch {
	case used >= limit:
		return "reached"
	case float64(used)/share > float64(limit):
		return "before the reset"
	}
	return "after the reset"
}

// TestMonthlyCountersKeepTheirPace seeds every day of a month and reads each
// monthly counter against its License's grant. Two counters are on their way
// past their limit and say so all month, until they are there; every other is
// not, once enough of the month has gone by for a small whole number to tell a
// pace. No counter is ever above what a report would have been accepted up to.
func TestMonthlyCountersKeepTheirPace(t *testing.T) {
	overrunning := map[string]bool{
		"ninja-osaka-prod monthly-reservations": true,
		"demo-restaurant-prod monthly-orders":   true,
	}
	const readableFromDay = 9
	for day := 1; day <= 31; day++ {
		now := time.Date(2026, 12, day, 9, 0, 0, 0, time.UTC)
		for _, cust := range customers {
			for _, inst := range cust.Instances {
				for _, slug := range []string{"monthly-orders", "monthly-reservations"} {
					ent, _ := entitlementBySlug(slug)
					share, err := windowShare(ent, now)
					require.NoError(t, err)
					usage := inst.UsageValues[slug].at(share)
					limit, overage := numberGrant(t, instanceGrants(t, inst)[slug])
					name := inst.Slug + " " + slug

					require.Positive(t, usage.Value, name)
					require.Positive(t, usage.EventCount, name)
					require.LessOrEqualf(t, float64(usage.Value), limit*(1+float64(overage)/100), "%s on day %d", name, day)
					if day < readableFromDay {
						continue
					}
					outlook := monthlyOutlook(usage.Value, int32(limit), share)
					if overrunning[name] {
						require.NotEqualf(t, "after the reset", outlook, "%s on day %d: %d of %v", name, day, usage.Value, limit)
					} else {
						require.Equalf(t, "after the reset", outlook, "%s on day %d: %d of %v", name, day, usage.Value, limit)
					}
				}
			}
		}
	}

	ninja := instanceBySlug(t, "ninja-osaka-prod").UsageValues["monthly-reservations"]
	require.Equal(t, usageEntry{Value: 30, EventCount: 4, Cap: 50}, ninja.at(0.5))
	require.Equal(t, usageEntry{Value: 50, EventCount: 8, Cap: 50}, ninja.at(1), "a hard limit stops the counter")
	require.Equal(t, usageEntry{Value: 1, EventCount: 1, Cap: 50}, ninja.at(0), "the first moment of a month")
}

func TestOnlyPeriodicCountersAreScaled(t *testing.T) {
	for _, now := range seedDays {
		for _, slug := range usageEntitlementOrder {
			ent, ok := entitlementBySlug(slug)
			require.True(t, ok, slug)
			share, err := windowShare(ent, now)
			require.NoError(t, err)
			if ent.ResetPeriod == nil {
				require.InDelta(t, 1, share, 0, slug)
				continue
			}
			require.GreaterOrEqual(t, share, 0.0)
			require.Less(t, share, 1.0)
		}
	}
	for _, cust := range customers {
		for _, inst := range cust.Instances {
			for slug, usage := range inst.UsageValues {
				if usage.Cap == 0 {
					continue
				}
				ent, _ := entitlementBySlug(slug)
				require.NotNilf(t, ent.ResetPeriod, "%q caps %q, a lifetime counter", inst.Slug, slug)
				limit, overage := numberGrant(t, instanceGrants(t, inst)[slug])
				require.Zerof(t, overage, "%q: %q is no hard limit", inst.Slug, slug)
				require.InDeltaf(t, limit, float64(usage.Cap), 0, "%q stops %q short of its limit", inst.Slug, slug)
			}
		}
	}
}

func TestCustomersCarryExampleContactDetails(t *testing.T) {
	for _, cust := range customers {
		require.Equal(t, cust.Slug+".example", cust.Domain)
		require.NoError(t, customersschema.ValidateBillingEmail("CreateCustomer", cust.BillingEmail))
		require.Truef(t, strings.HasSuffix(cust.BillingEmail, "@"+cust.Domain), "%q", cust.BillingEmail)
	}
}

func TestInstancesShowEveryStatusButAnIncident(t *testing.T) {
	statuses := map[instanceschema.InstanceStatus][]string{}
	stages := map[string]string{}
	for _, cust := range customers {
		for _, inst := range cust.Instances {
			if inst.Status != instanceschema.InstanceStatusHealthy {
				statuses[inst.Status] = append(statuses[inst.Status], inst.Slug)
			}
			if inst.LifecycleStage != nil {
				stages[inst.Slug] = *inst.LifecycleStage
			}
		}
	}
	require.Equal(t, map[instanceschema.InstanceStatus][]string{
		instanceschema.InstanceStatusDegraded:    {"ninja-osaka-delivery"},
		instanceschema.InstanceStatusMaintenance: {"sakura-tokyo-demo"},
	}, statuses)
	require.Equal(t, map[string]string{
		"sakura-tokyo-prod": "ACTIVE", "ninja-osaka-prod": "ACTIVE", "ninja-osaka-delivery": "TRIAL",
		"demo-restaurant-prod": "Onboarding", "kappa-kyoto-prod": "AT_RISK",
	}, stages)
}

// TestInstanceExtrasFitTheirInstance checks what instances hold on top of their
// License against the rules the API keeps, so that a change to the dataset
// which breaks one fails here rather than at the end of a seed: an add-on fits
// the License's family and its own maximum quantity, a voucher applies to the
// License version and has not expired, an exception ends after the seed, gives
// its reason and is not on a combined entitlement.
func TestInstanceExtrasFitTheirInstance(t *testing.T) {
	var got []string
	for _, cust := range customers {
		for _, inst := range cust.Instances {
			family, version := instanceLicense(t, inst)
			for _, held := range inst.Addons {
				addon := addonBySlug(t, held.Slug)
				require.Contains(t, addon.Compatible, family)
				require.NoError(t, addoncatalogue.ValidateQuantity("AttachInstanceAddon", held.Quantity, addon.Addon.MaxQuantity))
				got = append(got, fmt.Sprintf("%s add-on %s x%d", inst.Slug, held.Slug, held.Quantity))
			}
			for _, code := range inst.Vouchers {
				voucher := voucherByCode(t, code)
				require.Contains(t, voucher.ApplicableLicenses, version)
				require.Nilf(t, voucher.Draft.ExpiresAt, "%s may have expired", code)
				require.Emptyf(t, voucher.Draft.FlagGrants, "%s would decide a flag's answer on %q, over its rules", code, inst.Slug)
				got = append(got, fmt.Sprintf("%s voucher %s", inst.Slug, code))
			}
			for _, exception := range inst.Exceptions {
				ent, ok := entitlementBySlug(exception.EntitlementSlug)
				require.True(t, ok, exception.EntitlementSlug)
				require.Nil(t, ent.UsageSource)
				require.Positive(t, exception.EndsInDays)
				require.NotEmpty(t, strings.TrimSpace(exception.Reason))
				require.LessOrEqual(t, len(exception.Reason), 500)
				got = append(got, fmt.Sprintf("%s exception %s %s %s for %d days",
					inst.Slug, exception.EntitlementSlug, exception.Kind, exception.Value, exception.EndsInDays))
			}
		}
	}
	require.Equal(t, []string{
		"ninja-osaka-delivery add-on extra-delivery-drivers x1",
		"ninja-osaka-delivery voucher WELCOME20",
		"ninja-osaka-delivery voucher NEW-LOCATION",
		"demo-restaurant-prod exception menu-items ADD 5 for 30 days",
		"kappa-kyoto-prod voucher PEAK-SEASON",
	}, got)
}

// instanceLicense is the slug of inst's license family, and of its version.
func instanceLicense(t *testing.T, inst instanceDef) (family, version string) {
	t.Helper()
	i := slices.IndexFunc(licenses, func(l licenseDef) bool { return l.Name == inst.LicenseName })
	require.GreaterOrEqual(t, i, 0)
	lic := licenses[i]
	if inst.LicenseVersion > 0 {
		return lic.Slug, versionSlug(lic, inst.LicenseVersion-1)
	}
	vi := slices.IndexFunc(lic.Versions, func(v licenseVersionDef) bool { return v.IsDefault })
	require.GreaterOrEqualf(t, vi, 0, "license %q has no default", lic.Name)
	return lic.Slug, versionSlug(lic, vi)
}

// TestTheFirstFlagsAnswerAsTheyAlwaysHave pins the rules and the default of the
// eight flags that examples and sample applications are written against, on any
// day the seed runs. What each serves is stated outside this repository, so a
// change that fails here is a change to those texts first. A page that needs
// another shape of rule gets a flag of its own.
func TestTheFirstFlagsAnswerAsTheyAlwaysHave(t *testing.T) {
	type answers struct{ Slug, Targetings, Default string }
	betaRule := func(name, list, variant string) string {
		return fmt.Sprintf(`{"type":"basic","name":%q,"variant":%q,"rule":"has(__kaiten.instance) && has(__kaiten.instance.metadata.%s) && 'order-forecast' in __kaiten.instance.metadata.%s"}`,
			name, variant, list, list)
	}
	want := []answers{
		{
			"delivery-tracking-enabled",
			`[{"type":"basic","name":"Delivery tracking entitlement granted","variant":"on","rule":"__kaiten.entitlements['delivery-tracking'] == true"}]`,
			`{"type":"basic","value":"off"}`,
		},
		{
			"analytics-dashboard-enabled",
			`[{"type":"basic","name":"Sakura Tokyo, high order volume","variant":"on","rule":"__kaiten.customer.slug == 'sakura-tokyo' && orderCount > 10"}]`,
			`{"type":"basic","value":"off"}`,
		},
		{
			"new-ordering-flow",
			`[{"type":"basic","name":"Demo Restaurant","variant":"on","rule":"__kaiten.customer.slug == 'demo-restaurant'"}]`,
			`{"type":"basic","value":"off"}`,
		},
		{
			"random-discount",
			`[{"type":"rollout_percentage","name":"50/50 rollout","rule":"true","distribution":{"off":50,"on":50}}]`,
			`{"type":"basic","value":"off"}`,
		},
		{
			"promo-banner",
			`[{"type":"basic","name":"Standard or Premium license","variant":"salmon-week","rule":"__kaiten.license.familySlug in ['standard', 'premium']"}]`,
			`{"type":"basic","value":"control"}`,
		},
		{
			"discount-campaign",
			`[{"type":"basic","name":"Premium license","variant":"autumn-10","rule":"__kaiten.license.familySlug == 'premium'"}]`,
			`{"type":"basic","value":"none"}`,
		},
		{
			"loyalty-offer",
			`[{"type":"basic","name":"10+ orders","variant":"free-maki","rule":"orderCount >= 10"}]`,
			`{"type":"basic","value":"none"}`,
		},
		{
			"order-forecast",
			"[" + betaRule("Opted out", "betaOptOut", "off") + "," + betaRule("Invited", "betaAccess", "on") + "," + betaRule("Opted in", "betaOptIn", "on") + "]",
			`{"type":"basic","value":"off"}`,
		},
	}
	for _, now := range seedDays {
		flags := featureFlags(now)
		require.GreaterOrEqual(t, len(flags), len(want))
		for i, expected := range want {
			flag := flags[i]
			require.Equal(t, expected.Slug, flag.Slug)
			require.Truef(t, flag.Enabled, "%q is turned off", flag.Slug)
			targetings, err := json.Marshal(flag.Targetings)
			require.NoError(t, err)
			require.JSONEqf(t, expected.Targetings, string(targetings), "the rules of %q", flag.Slug)
			defaultVariant, err := json.Marshal(flag.DefaultVariant)
			require.NoError(t, err)
			require.JSONEqf(t, expected.Default, string(defaultVariant), "the default of %q", flag.Slug)
		}
	}
}

// flagSignals is what the console finds to say about a flag nobody has
// evaluated yet, by the rules it ranks the list with, except the count of
// evaluations and the vouchers.
func flagSignals(flag schema.FeatureFlag, now time.Time) []string {
	var signals []string
	served := flag.DefaultVariant.GetVariantValue().GetVariants()
	for _, targeting := range flag.Targetings {
		served = append(served, targeting.GetVariantValue().GetVariants()...)
		if strings.Contains(targeting.GetRule().Value, "__kaiten.license.slug") {
			signals = append(signals, "names a version")
		}
		if dated, ok := targeting.(*schema.RolloutDateTargeting); ok {
			switch {
			case now.Before(dated.Start.Date):
				signals = append(signals, "rollout scheduled")
			case now.After(dated.End.Date):
				signals = append(signals, "rollout complete")
			default:
				signals = append(signals, "rollout running")
			}
		}
	}
	for _, variant := range flag.Variants {
		if !slices.Contains(served, variant.Name) {
			signals = append(signals, "unused "+variant.Name)
		}
	}
	if !flag.Enabled {
		signals = append(signals, "disabled")
	}
	if len(flag.Targetings) == 0 {
		signals = append(signals, "no rule")
	}
	return signals
}

func TestFlagsGiveTheListSomethingToRank(t *testing.T) {
	for _, now := range seedDays {
		got := map[string][]string{}
		for _, flag := range featureFlags(now) {
			if signals := flagSignals(flag, now); len(signals) > 0 {
				got[flag.Slug] = signals
			}
		}
		require.Equal(t, map[string][]string{
			"group-ordering":        {"rollout running"},
			"allergen-labels":       {"rollout complete"},
			"reservation-reminders": {"rollout scheduled"},
			"table-qr-ordering":     {"names a version"},
			"legacy-loyalty-points": {"unused double", "disabled"},
			"restaurant-theme":      {"unused matsuri", "no rule"},
		}, got, now)
	}
}

// TestDatedRolloutsKeepTheirDistanceToTheSeed pins the three rollouts in whole
// UTC days from the seed's own day, and the discount campaign's end after it.
func TestDatedRolloutsKeepTheirDistanceToTheSeed(t *testing.T) {
	for _, now := range seedDays {
		today := now.UTC().Truncate(24 * time.Hour)
		days := func(at time.Time) int { return int(at.Sub(today).Hours() / 24) }
		got := map[string]string{}
		for _, flag := range featureFlags(now) {
			for _, targeting := range flag.Targetings {
				if dated, ok := targeting.(*schema.RolloutDateTargeting); ok {
					require.Equal(t, dated.Start.Date, dated.Start.Date.Truncate(24*time.Hour))
					got[flag.Slug] = fmt.Sprintf("%s: %s %d%% day %+d, %s %d%% day %+d", dated.Name,
						dated.Start.Variant, dated.Start.Percentage, days(dated.Start.Date),
						dated.End.Variant, dated.End.Percentage, days(dated.End.Date))
				}
			}
			if flag.Slug == "discount-campaign" {
				endsAt, err := time.Parse(time.RFC3339, flag.Variants[1].Value.(map[string]any)["endsAt"].(string))
				require.NoError(t, err)
				require.Equal(t, today.AddDate(0, 0, 54).Add(-time.Second), endsAt)
			}
		}
		require.Equal(t, map[string]string{
			"group-ordering":        "Standard restaurants: off 0% day -8, on 100% day +21",
			"allergen-labels":       "Premium restaurants: off 0% day -22, on 100% day -8",
			"reservation-reminders": "Every restaurant: off 0% day +6, on 100% day +8",
		}, got, now)
	}
}

// TestReleasesReachTheZonesOneAfterTheOther pins the release each zone ends on,
// and that the newest is only just out. The releases customers hear about say
// what changed.
func TestReleasesReachTheZonesOneAfterTheOther(t *testing.T) {
	runs := map[string]string{}
	var last time.Time
	for _, deployment := range deployments {
		require.Truef(t, deployment.CreatedAt.After(last), "%v is out of order", deployment)
		last = deployment.CreatedAt
		runs[deployment.ZoneKey] = deployment.ReleaseVersion
	}
	require.Equal(t, map[string]string{
		zoneKeySharedEU: "2026.12.0", zoneKeySharedAPAC: "2026.8.0", zoneKeySakuraDedicated: "2026.7.0",
	}, runs)
	require.Equal(t, 48*time.Hour, datasetReferenceDate.Sub(last))

	var noted []string
	for _, rel := range releases {
		if rel.ReleaseNote != "" {
			noted = append(noted, rel.Slug)
		}
	}
	require.Equal(t, []string{"r-2026-8-0", "r-2026-12-0"}, noted)
}

func TestTheViewerIsASharedIdentityAndNotTheOwner(t *testing.T) {
	require.NotEqual(t, seedkit.DevData.PrimaryUserExternalID, viewerExternalID)
	require.True(t, slices.ContainsFunc(seedkit.DevData.Users, func(u seedkit.UserIdentity) bool { return u.ExternalID == viewerExternalID }))
}
