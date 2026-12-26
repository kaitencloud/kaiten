package demo

import (
	"encoding/json"
	"fmt"
	"os"
	"testing"

	"github.com/stretchr/testify/require"

	entitlementvalue "github.com/kaitencloud/kaiten/api/internal/modules/entitlements/value"
	"github.com/kaitencloud/kaiten/api/internal/modules/featureflags/schema"
)

// contract is the part of the dataset that the documentation's runnable
// examples and the reference application count on. testdata/contract.json holds
// it as it stood in Kaiten 26.12.4.
type contract struct {
	// Flags are what an evaluation can answer, whole: rules, default, variants
	// with their payloads, and the metadata every answer carries.
	Flags []contractFlag `json:"flags"`
	// Instances are read by slug.
	Instances map[string]contractInstance `json:"instances"`
	// Zones maps a zone's key to its journal, oldest entry first: the last one
	// is what the zone runs.
	Zones map[string][]string `json:"zones"`
	// Releases maps a release's slug to its version, description and components.
	Releases map[string][]string `json:"releases"`
}

type contractFlag struct {
	Slug       string                 `json:"slug"`
	Type       string                 `json:"type"`
	Enabled    bool                   `json:"enabled"`
	Metadata   map[string]any         `json:"metadata"`
	Variants   []schema.Variant       `json:"variants"`
	Targetings schema.Targetings      `json:"targetings"`
	Default    *schema.DefaultVariant `json:"default"`
}

type contractInstance struct {
	Customer string `json:"customer"`
	License  string `json:"license"`
	Zone     string `json:"zone"`
	Created  string `json:"created"`
	// OldestOfCustomer is whether an evaluation that names the customer alone
	// is about this instance.
	OldestOfCustomer bool           `json:"oldestOfCustomer"`
	Metadata         map[string]any `json:"metadata"`
	// Entitlements maps an entitlement's slug to its effective value and its
	// usage, one line for each resource where it counts per resource.
	Entitlements map[string][]string `json:"entitlements"`
}

// contractOf reads the contract out of the dataset. added is what an instance
// holds of an entitlement on top of its License's grant.
func contractOf(t *testing.T, added func(inst instanceDef, slug string) float64) contract {
	t.Helper()
	out := contract{Flags: nil, Instances: map[string]contractInstance{}, Zones: map[string][]string{}, Releases: map[string][]string{}}

	for _, flag := range featureFlags {
		out.Flags = append(out.Flags, contractFlag{
			Slug: flag.Slug, Type: flag.Type, Enabled: flag.Enabled, Metadata: flag.Metadata,
			Variants: flag.Variants, Targetings: flag.Targetings, Default: flag.DefaultVariant,
		})
	}

	for _, cust := range customers {
		oldest := cust.Instances[0]
		for _, inst := range cust.Instances {
			// No creation date is "created by the seed", the newest there is.
			if !inst.CreatedAt.IsZero() && (oldest.CreatedAt.IsZero() || inst.CreatedAt.Before(oldest.CreatedAt)) {
				oldest = inst
			}
		}
		for _, inst := range cust.Instances {
			_, version := instanceLicense(t, inst)
			created := "by the seed"
			if !inst.CreatedAt.IsZero() {
				created = datasetReferenceDate.Sub(inst.CreatedAt).String() + " before"
			}
			held := map[string][]string{}
			for slug, grant := range instanceGrants(t, inst) {
				held[slug] = entitlementLines(t, inst, slug, grant, added(inst, slug))
			}
			out.Instances[inst.Slug] = contractInstance{
				Customer: cust.Slug, License: version, Zone: inst.ZoneKey, Created: created,
				OldestOfCustomer: inst.Slug == oldest.Slug, Metadata: inst.MetadataPayload(), Entitlements: held,
			}
		}
	}

	for _, deployment := range deployments {
		out.Zones[deployment.ZoneKey] = append(out.Zones[deployment.ZoneKey],
			fmt.Sprintf("%s, %s before", deployment.ReleaseVersion, datasetReferenceDate.Sub(deployment.CreatedAt)))
	}
	bundles, err := releaseBundles()
	require.NoError(t, err)
	for _, rel := range releases {
		out.Releases[rel.Slug] = append([]string{rel.Version, rel.Description}, bundles[rel.Version]...)
	}
	return out
}

// entitlementLines is what inst is entitled to of slug, and what it has used.
func entitlementLines(t *testing.T, inst instanceDef, slug string, grant entitlementGrant, added float64) []string {
	t.Helper()
	if grant.LimitCapExceededOveragePercent == nil {
		value, err := json.Marshal(grant.Value["value"])
		require.NoError(t, err)
		return []string{string(value)}
	}
	limit := "unlimited"
	if grant.Value["value"] != any(entitlementvalue.UnlimitedThreshold) {
		value, overage := numberGrant(t, grant)
		limit = fmt.Sprintf("%v +%d%%", value+added, overage)
	}
	var lines []string
	if usage, ok := inst.UsageValues[slug]; ok {
		lines = append(lines, fmt.Sprintf("%d of %s in %d reports", usage.Value, limit, usage.EventCount))
	}
	for _, resource := range inst.ResourceUsageValues[slug] {
		lines = append(lines, fmt.Sprintf("%s: %d of %s in %d reports", resource.Key, resource.Value, limit, resource.EventCount))
	}
	return lines
}

const contractFile = "testdata/contract.json"

// TestTheDatasetKeepsItsContract compares the dataset with what it held in
// Kaiten 26.12.4, on everything an example or a sample application reads: each
// instance's License, zone, metadata, limits and usage, and whether it is its
// customer's oldest; the eight flags, whole; the journal of each zone; each
// release. Three limits and one usage differ, on the one instance no example
// reports on or reads a limit of, and are listed here with what they became.
//
// A failure is a published example that no longer gives what its page prints.
// The way out is another entity, not another value in the file.
func TestTheDatasetKeepsItsContract(t *testing.T) {
	raw, err := os.ReadFile(contractFile)
	require.NoError(t, err)
	var want contract
	require.NoError(t, json.Unmarshal(raw, &want))

	pilot := want.Instances["ninja-osaka-delivery"].Entitlements
	for slug, line := range map[string][2]string{
		"menu-items":       {"4 of 10 +10% in 4 reports", "4 of 15 +10% in 4 reports"},
		"delivery-drivers": {"3 of 5 +10% in 3 reports", "3 of 12 +10% in 3 reports"},
		// The counter that follows the day (usageEntry.LeadDays): as declared.
		"monthly-reservations": {"34 of 300 +10% in 8 reports", "300 of 300 +10% in 60 reports"},
	} {
		require.Equal(t, []string{line[0]}, pilot[slug], slug)
		pilot[slug] = []string{line[1]}
	}

	expected, err := json.Marshal(want)
	require.NoError(t, err)
	got, err := json.Marshal(contractOf(t, func(inst instanceDef, slug string) float64 { return addedTo(t, inst, slug) }))
	require.NoError(t, err)
	require.JSONEq(t, string(expected), string(got))

	for _, cust := range customers {
		for _, inst := range cust.Instances {
			for slug, usage := range inst.UsageValues {
				if usage.LeadDays != 0 {
					require.Equal(t, "ninja-osaka-delivery monthly-reservations", inst.Slug+" "+slug, "a counter that follows the day")
				}
			}
		}
	}
}

// TestTheDocumentedVouchersAreUnredeemed keeps the five vouchers the examples
// redeem, count and delete as a new organization has them: an instance redeems
// a voucher once, and a voucher redeemed once can no longer be deleted. Their
// definitions are pinned by TestVouchersFollowTheCaptures.
func TestTheDocumentedVouchersAreUnredeemed(t *testing.T) {
	redemptions := map[string]int{}
	for _, voucher := range vouchers {
		redemptions[*voucher.Draft.Code] = 0
	}
	for _, cust := range customers {
		for _, inst := range cust.Instances {
			for _, code := range inst.Vouchers {
				redemptions[code]++
			}
		}
	}
	require.Equal(t, map[string]int{
		"WELCOME20": 0, "PEAK-SEASON": 0, "TRACKING-PILOT": 0, "NEW-LOCATION": 0, "SUMMER-FESTIVAL": 0,
		"COURIER-PILOT": 1,
	}, redemptions)
}
