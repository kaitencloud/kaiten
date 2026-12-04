package instances_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/uow"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/addentitlementtogroup"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/createentitlementgroup"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/period"
	entitlementschema "github.com/kaitencloud/kaiten/api/internal/modules/entitlements/schema"
	db "github.com/kaitencloud/kaiten/api/internal/modules/instances/infrastructure/db"
	instanceschema "github.com/kaitencloud/kaiten/api/internal/modules/instances/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/slugutil"
)

// newGroupOf creates an entitlement group holding the given entitlements.
func newGroupOf(t *testing.T, entitlementSlugs ...string) *entitlementschema.EntitlementGroup {
	t.Helper()
	slug, err := slugutil.GenerateUnique("resource-group")
	require.NoError(t, err)
	group, err := createentitlementgroup.NewCommandRepository(uow.NewUnitOfWork(testServer.Dependencies.DB)).
		CreateEntitlementGroup(t.Context(), createentitlementgroup.CreateEntitlementGroupInput{Name: "Quotas", Slug: slug}, testDb.DefaultData.OrganizationID)
	require.NoError(t, err)
	for _, entitlementSlug := range entitlementSlugs {
		_, err := addentitlementtogroup.NewCommandRepository(uow.NewUnitOfWork(testServer.Dependencies.DB)).
			AddEntitlementToGroup(t.Context(), group.Slug, entitlementSlug, testDb.DefaultData.OrganizationID)
		require.NoError(t, err)
	}
	return group
}

func groupUsageOf(t *testing.T, groupSlug, instanceSlug string) map[string]entitlementschema.EntitlementGroupUsage {
	t.Helper()
	list := sendInstanceRequest[[]entitlementschema.EntitlementGroupUsage](t, http.MethodGet,
		"/api/entitlement-groups/"+groupSlug+"/usage?instance="+instanceSlug, nil, fiber.StatusOK)
	out := make(map[string]entitlementschema.EntitlementGroupUsage, len(list))
	for _, usage := range list {
		out[usage.EntitlementSlug] = usage
	}
	return out
}

// A group's usage tells a RESOURCE member's resources as the member's own usage
// does: the same block, from the same counts.
func TestGroupUsage_PerResourceMember(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })

	t.Run("CarriesTheResourcesBlockOfTheEntitlementsOwnRead", func(t *testing.T) {
		instances := newInstances(t, 1)
		perResource := newResourceEntitlement(t)
		plain := newEntitlement(t)
		assignHardLimit(t, instances[0].LicenseSlug, perResource.Slug, 4)
		assignHardLimit(t, instances[0].LicenseSlug, plain.Slug, 4)
		requireResourceReport(t, fiber.StatusOK, instances[0].Slug, perResource.Slug, "stigg", 2, "append")
		requireResourceReport(t, fiber.StatusOK, instances[0].Slug, perResource.Slug, "paid", 4, "append")
		requireResourceReport(t, fiber.StatusOK, instances[0].Slug, perResource.Slug, "schematic", 4, "append")
		requireStatus(t, fiber.StatusOK, instances[0].Slug, plain.Slug, 1, "append")
		group := newGroupOf(t, perResource.Slug, plain.Slug)

		usages := groupUsageOf(t, group.Slug, instances[0].Slug)
		own := getEntitlementUsage(t, instances[0].Slug, perResource.Slug)

		member := usages[perResource.Slug]
		require.NotNil(t, member.Resources)
		require.EqualValues(t, 3, member.Resources.Count)
		require.EqualValues(t, 2, member.Resources.AtLimit)
		require.Equal(t, own.Resources, member.Resources, "the entitlement's own read and the group's say the same")
		require.Equal(t, 4.0, member.UsageValue.Number.Value, "the row stays the highest counter")
		require.Nil(t, usages[plain.Slug].Resources, "a member that counts per instance has no resources block")
	})

	t.Run("WhenTheWindowClosed_NoResourceIsAtItsLimit", func(t *testing.T) {
		instances := newInstances(t, 1)
		entitlement := newResourceEntitlement(t, withPeriod(period.Month, period.Calendar))
		assignHardLimit(t, instances[0].LicenseSlug, entitlement.Slug, 4)
		current, err := period.Current(databaseNow(t), period.Month, period.Calendar, time.Time{})
		require.NoError(t, err)
		previous := current.Start.AddDate(0, -1, 0)
		seedResource(t, instances[0].ID, entitlement.ID, "stigg", 4, 3, &previous)
		seedResource(t, instances[0].ID, entitlement.ID, "paid", 4, 2, &previous)
		_, err = testServer.Dependencies.DB.Exec(t.Context(), `
			INSERT INTO entitlement_usage (entitlement_id, instance_id, organization_id, value, period_start, report_seq)
			VALUES ($1, $2, $3, '{"type":"number","value":4,"event_count":3}'::jsonb, $4, 2)`,
			entitlement.ID, instances[0].ID, testDb.DefaultData.OrganizationID, previous)
		require.NoError(t, err)
		group := newGroupOf(t, entitlement.Slug)

		member := groupUsageOf(t, group.Slug, instances[0].Slug)[entitlement.Slug]

		require.Equal(t, 0.0, member.UsageValue.Number.Value)
		require.NotNil(t, member.Resources)
		require.EqualValues(t, 2, member.Resources.Count, "they are still resources")
		require.EqualValues(t, 0, member.Resources.AtLimit, "and none is at its limit now")
	})
}

// Only the entitlement's own read counts the resources: the read of one resource
// and the list of them discard the counts, and the query does not run them.
func TestEntitlementUsage_ResourcesBlockOnlyOnTheEntitlementsOwnRead(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	instances := newInstances(t, 1)
	entitlement := newResourceEntitlement(t)
	assignHardLimit(t, instances[0].LicenseSlug, entitlement.Slug, 4)
	requireResourceReport(t, fiber.StatusOK, instances[0].Slug, entitlement.Slug, "stigg", 4, "append")
	requireResourceReport(t, fiber.StatusOK, instances[0].Slug, entitlement.Slug, "paid", 1, "append")

	own := getEntitlementUsage(t, instances[0].Slug, entitlement.Slug)
	require.NotNil(t, own.Resources)
	require.EqualValues(t, 2, own.Resources.Count)
	require.EqualValues(t, 1, own.Resources.AtLimit)
	one := sendInstanceRequest[instanceschema.EntitlementUsage](t, http.MethodGet,
		"/api/instances/"+instances[0].Slug+"/entitlements/"+entitlement.Slug+"/resources/stigg/usage", nil, fiber.StatusOK)
	require.Nil(t, one.Resources, "one resource's usage carries no resources block")
	require.NotNil(t, one.ResourceKey)

	// The counts are zero both when the query skips them and when it ran them and found
	// nothing, so the outputs alone cannot tell the two apart. pg_stat_xact_user_functions
	// does: inside one transaction it says how often each counting function was called.
	tx, err := testServer.Dependencies.DB.Begin(t.Context())
	require.NoError(t, err)
	t.Cleanup(func() { _ = tx.Rollback(t.Context()) })
	_, err = tx.Exec(t.Context(), "SET LOCAL track_functions = 'all'")
	require.NoError(t, err)
	queries := db.New(tx)
	read := func(resourceKey *string, withCounts bool) (row db.GetEntitlementUsageForInstanceOrDefaultRow, calls int) {
		row, err := queries.GetEntitlementUsageForInstanceOrDefault(t.Context(), db.GetEntitlementUsageForInstanceOrDefaultParams{
			ResourceKey: resourceKey, WithResourceCounts: withCounts,
			OrganizationID: testDb.DefaultData.OrganizationID, InstanceSlug: instances[0].Slug, EntitlementSlug: entitlement.Slug,
		})
		require.NoError(t, err)
		require.NoError(t, tx.QueryRow(t.Context(),
			"SELECT coalesce(sum(calls), 0)::int FROM pg_stat_xact_user_functions WHERE funcname LIKE 'entitlement_resource%'").Scan(&calls))
		return row, calls
	}
	key := "stigg"
	row, calls := read(nil, true)
	require.EqualValues(t, 2, row.ResourceCount)
	require.EqualValues(t, 1, row.ResourcesAtLimit)
	require.Equal(t, 2, calls, "the entitlement's own read runs both counting functions")
	// The statistics are cumulative inside the transaction: each case adds nothing.
	for name, c := range map[string]struct {
		key   *string
		count bool
	}{
		"the list's read":               {nil, false},
		"one resource's read":           {&key, false},
		"a keyed read, even when asked": {&key, true},
	} {
		row, after := read(c.key, c.count)
		require.Zero(t, row.ResourceCount, name)
		require.Zero(t, row.ResourcesAtLimit, name)
		require.Equal(t, 2, after, name+": the counting functions are not called")
	}
}
