package instances_test

import (
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// A group lists its members one by one, each as that member is read on its own: a
// combined member is the weighted sum of the sources the instance is granted, a
// member that counts per resource carries the resources block of its own read
// beside its highest counter, and any other is its own counter. One group holds
// the three, and none of them reads another's way.
func TestGroupUsage_CombinedAndPerResourceMembersInOneGroup(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	world := newCreditsWorld(t)
	mustReport(t, world.instance.Slug, "firecrawl-credits", 300)
	mustReport(t, world.instance.Slug, "scraped-pages", 100)
	perResource := newResourceEntitlement(t)
	assignHardLimit(t, world.license.Slug, perResource.Slug, 4)
	requireResourceReport(t, fiber.StatusOK, world.instance.Slug, perResource.Slug, "stigg", 4, "append")
	requireResourceReport(t, fiber.StatusOK, world.instance.Slug, perResource.Slug, "paid", 1, "append")
	group := newGroupOf(t, "credits", "firecrawl-credits", perResource.Slug)

	members := groupUsageOf(t, group.Slug, world.instance.Slug)

	require.Len(t, members, 3)

	combined := members["credits"]
	require.NotNil(t, combined.UsageValue)
	require.NotNil(t, combined.UsageValue.Number)
	assert.InDelta(t, 180, combined.UsageValue.Number.Value, 1e-9, "0.4 x 300 + 0.6 x 100")
	require.NotNil(t, combined.LicenseValue)
	require.NotNil(t, combined.LicenseValue.Number)
	assert.InDelta(t, 1000, combined.LicenseValue.Number.Value, 1e-9, "0.4 x 1000 + 0.6 x 1000")
	assert.Nil(t, combined.Resources, "a combined member counts nothing of its own")

	calculated := members["firecrawl-credits"]
	require.NotNil(t, calculated.UsageValue)
	require.NotNil(t, calculated.UsageValue.Number)
	assert.InDelta(t, 300, calculated.UsageValue.Number.Value, 1e-9)
	assert.Nil(t, calculated.Resources, "a member that counts per instance has no resources block")

	counted := members[perResource.Slug]
	require.NotNil(t, counted.UsageValue)
	require.NotNil(t, counted.UsageValue.Number)
	assert.InDelta(t, 4, counted.UsageValue.Number.Value, 1e-9, "the row stays the highest counter")
	require.NotNil(t, counted.Resources)
	assert.EqualValues(t, 2, counted.Resources.Count)
	assert.EqualValues(t, 1, counted.Resources.AtLimit)
	assert.Equal(t, getEntitlementUsage(t, world.instance.Slug, perResource.Slug).Resources, counted.Resources,
		"the entitlement's own read and the group's say the same")
}
