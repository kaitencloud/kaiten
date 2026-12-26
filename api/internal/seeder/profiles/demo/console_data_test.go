package demo

import (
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

// TestOneCountWarns keeps the warning off every count the examples report on:
// they print what each report fires, and that no warning does.
func TestOneCountWarns(t *testing.T) {
	warned := map[string]int32{}
	for _, ent := range entitlements {
		require.NoError(t, entitlementschema.ValidateWarningThresholdConfiguration(ent.Type, ent.WarningThresholdPercent), ent.Slug)
		if ent.WarningThresholdPercent != nil {
			warned[ent.Slug] = *ent.WarningThresholdPercent
		}
	}
	require.Equal(t, map[string]int32{"delivery-drivers": 80}, warned)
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
		"demo-restaurant-prod": "healthy",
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
			"kappa-kyoto-prod":     -5,
			"sakura-tokyo-demo":    30,
			"ninja-osaka-delivery": 120,
		}, ends, now)
	}
}

// outlookOf is what the console writes about a monthly counter, by its own rule
// at a given instant: whether, at the average pace since the month began, the
// limit is met before the reset. It says nothing until a full day has gone by.
func outlookOf(used, limit int32, elapsed, month time.Duration) string {
	switch {
	case used >= limit:
		return "reached"
	case elapsed < 24*time.Hour:
		return "too early"
	case float64(used)*float64(month)/float64(elapsed) > float64(limit):
		return "before the reset"
	}
	return "after the reset"
}

// TestTheLeadingCounterReachesItsLimitThisMonth seeds at every hour of a short
// and of a long month, and reads the one counter that follows the day every
// hour for the day after: it is to reach its limit before the reset, all along,
// but for the first day of a month, when the console draws no pace, and the
// last four hours, when a counter one short of its limit will not make it.
func TestTheLeadingCounterReachesItsLimitThisMonth(t *testing.T) {
	inst := instanceBySlug(t, "ninja-osaka-delivery")
	entry := inst.UsageValues["monthly-reservations"]
	ent, _ := entitlementBySlug("monthly-reservations")
	grant, overage := numberGrant(t, instanceGrants(t, inst)["monthly-reservations"])
	require.Zero(t, addedTo(t, inst, "monthly-reservations"))
	require.Equal(t, int32(grant), entry.Value, "the entry's value is the grant it is on course to spend")
	require.Positive(t, overage, "nothing is refused when it gets there")

	for _, month := range []time.Time{
		time.Date(2027, 2, 1, 0, 0, 0, 0, time.UTC),
		time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC),
	} {
		length := month.AddDate(0, 1, 0).Sub(month)
		for seeded := time.Duration(0); seeded < length; seeded += time.Hour {
			written, err := entry.at(ent, month.Add(seeded))
			require.NoError(t, err)
			require.Positive(t, written.Value)
			require.Less(t, written.Value, entry.Value)
			require.Positive(t, written.EventCount)
			for read := seeded; read <= seeded+24*time.Hour && read < length; read += time.Hour {
				want := "before the reset"
				switch {
				case read < 24*time.Hour:
					want = "too early"
				case read > length-4*time.Hour:
					continue
				}
				require.Equalf(t, want, outlookOf(written.Value, entry.Value, read, length),
					"seeded %s into %s, read at %s: %d of %d", seeded, month.Format("January"), read, written.Value, entry.Value)
			}
		}
	}

	written, err := entry.at(ent, time.Date(2026, 12, 11, 12, 0, 0, 0, time.UTC))
	require.NoError(t, err)
	require.Equal(t, usageEntry{Value: 121, EventCount: 25}, written)

	drivers, _ := entitlementBySlug("delivery-drivers")
	_, err = entry.at(drivers, datasetReferenceDate)
	require.ErrorContains(t, err, "never resets")
}

// TestEveryOtherCounterIsWrittenAsItIs seeds on several days: whatever the
// examples quote does not depend on when the stack was started.
func TestEveryOtherCounterIsWrittenAsItIs(t *testing.T) {
	for _, now := range seedDays {
		for _, cust := range customers {
			for _, inst := range cust.Instances {
				for slug, usage := range inst.UsageValues {
					if usage.LeadDays != 0 {
						continue
					}
					ent, _ := entitlementBySlug(slug)
					written, err := usage.at(ent, now)
					require.NoError(t, err)
					require.Equal(t, usage, written, "%s %s", inst.Slug, slug)
				}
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
		"ninja-osaka-delivery voucher COURIER-PILOT",
		"ninja-osaka-delivery exception menu-items ADD 5 for 30 days",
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
		for _, flag := range allFeatureFlags(now) {
			if signals := flagSignals(flag, now); len(signals) > 0 {
				got[flag.Slug] = signals
			}
		}
		require.Equal(t, map[string][]string{
			"group-ordering":        {"rollout running"},
			"allergen-labels":       {"rollout complete"},
			"reservation-reminders": {"rollout scheduled"},
			"courier-tips":          {"names a version"},
			"legacy-loyalty-points": {"unused double", "disabled"},
			"menu-layout":           {"unused photo-grid", "no rule"},
		}, got, now)
	}
}

// TestDatedRolloutsKeepTheirDistanceToTheSeed pins the three rollouts in whole
// UTC days from the seed's own day.
func TestDatedRolloutsKeepTheirDistanceToTheSeed(t *testing.T) {
	for _, now := range seedDays {
		today := now.UTC().Truncate(24 * time.Hour)
		days := func(at time.Time) int { return int(at.Sub(today).Hours() / 24) }
		got := map[string]string{}
		for _, flag := range allFeatureFlags(now) {
			for _, targeting := range flag.Targetings {
				if dated, ok := targeting.(*schema.RolloutDateTargeting); ok {
					require.Equal(t, dated.Start.Date, dated.Start.Date.Truncate(24*time.Hour))
					got[flag.Slug] = fmt.Sprintf("%s: %s %d%% day %+d, %s %d%% day %+d", dated.Name,
						dated.Start.Variant, dated.Start.Percentage, days(dated.Start.Date),
						dated.End.Variant, dated.End.Percentage, days(dated.End.Date))
				}
			}
		}
		require.Equal(t, map[string]string{
			"group-ordering":        "Standard restaurants: off 0% day -8, on 100% day +21",
			"allergen-labels":       "Premium restaurants: off 0% day -22, on 100% day -8",
			"reservation-reminders": "Every restaurant: off 0% day +6, on 100% day +8",
		}, got, now)
	}
}

// TestOneReleaseHasItsNote keeps the note on the release no example reads back.
func TestOneReleaseHasItsNote(t *testing.T) {
	var noted []string
	for _, rel := range releases {
		if rel.ReleaseNote != "" {
			noted = append(noted, rel.Slug)
		}
	}
	require.Equal(t, []string{"r-2026-7-0"}, noted)
}

func TestTheViewerIsASharedIdentityAndNotTheOwner(t *testing.T) {
	require.NotEqual(t, seedkit.DevData.PrimaryUserExternalID, viewerExternalID)
	require.True(t, slices.ContainsFunc(seedkit.DevData.Users, func(u seedkit.UserIdentity) bool { return u.ExternalID == viewerExternalID }))
}
