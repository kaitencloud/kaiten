package entitlements_test

import (
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

// A combined entitlement sums counters that apply to the whole instance, and a per-resource
// entitlement keeps one counter for each resource: the two do not meet. A combined entitlement
// counts per instance itself, and none of its sources counts per resource. limitScope and
// usageSource are chosen once, so neither can be reached afterwards either.

func perResourceScope(e *schema.Entitlement) { e.LimitScope = ptr.To(schema.LimitScopeResource) }

func storedUsageSource(t *testing.T, slug string) string {
	t.Helper()
	var source string
	require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
		`SELECT usage_source::text FROM entitlement WHERE slug = $1 AND organization_id = $2`,
		slug, testDb.DefaultData.OrganizationID).Scan(&source))
	return source
}

func TestCreateCombinedEntitlement_APerResourceSourceIsRefused(t *testing.T) {
	t.Run("OnCreate_Is422WithItsOwnCodeAndNamesTheSource", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newSource(t, "seats")
		perResource := newSource(t, "sources-per-competitor", perResourceScope)
		require.Equal(t, schema.LimitScopeResource, *perResource.LimitScope)

		refused := problemOf(t, post(t, combinedPayload("total", src("seats", "1"), src("sources-per-competitor", "1"))), fiber.StatusUnprocessableEntity)

		assert.Equal(t, "CreateEntitlement.SourceIsPerResource", refused.Code)
		assert.Contains(t, refused.Detail, `"sources-per-competitor" counts per resource`)
		assert.Contains(t, refused.Detail, "counters that apply to the whole instance")
		assert.Equal(t, 0, countCombined(t), "a refused creation leaves no combined entitlement behind")
	})

	t.Run("WhereverItIsNamed", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newSource(t, "seats")
		newSource(t, "storage")
		newSource(t, "sources-per-competitor", perResourceScope)

		for name, sources := range map[string][]schema.EntitlementSource{
			"first":  {src("sources-per-competitor", "1"), src("seats", "1"), src("storage", "1")},
			"middle": {src("seats", "1"), src("sources-per-competitor", "1"), src("storage", "1")},
			"last":   {src("seats", "1"), src("storage", "1"), src("sources-per-competitor", "1")},
		} {
			t.Run(name, func(t *testing.T) {
				refused := problemOf(t, post(t, combinedPayload("total", sources...)), fiber.StatusUnprocessableEntity)

				assert.Equal(t, "CreateEntitlement.SourceIsPerResource", refused.Code)
			})
		}
	})

	t.Run("TheScopeIsToldBeforeWhatTheSourceIsAggregatedByOrItsWindow", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newSource(t, "seats")
		newSource(t, "averaged-per-resource", perResourceScope, aggregatedBy(schema.Average))
		newSource(t, "monthly-per-resource", perResourceScope, monthly("CALENDAR"))

		for _, slug := range []string{"averaged-per-resource", "monthly-per-resource"} {
			refused := problemOf(t, post(t, combinedPayload("total", src("seats", "1"), src(slug, "1"))), fiber.StatusUnprocessableEntity)

			assert.Equal(t, "CreateEntitlement.SourceIsPerResource", refused.Code, slug)
		}
	})

	t.Run("APerInstanceSourceIsStillSummed_BesideAPerResourceOne", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newSource(t, "seats")
		newSource(t, "storage", func(e *schema.Entitlement) { e.LimitScope = ptr.To(schema.LimitScopeInstance) })
		newSource(t, "sources-per-competitor", perResourceScope)

		created := newCombined(t, "total", src("seats", "1"), src("storage", "2"))

		assert.Equal(t, []string{"seats=1", "storage=2"}, sourceSlugs(created.Sources))
	})
}

func TestUpdateCombinedEntitlement_APerResourceSourceIsRefused(t *testing.T) {
	setup := func(t *testing.T) *schema.Entitlement {
		t.Helper()
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newSource(t, "source-a")
		newSource(t, "source-b")
		newSource(t, "source-c")
		newSource(t, "sources-per-competitor", perResourceScope)

		return newCombined(t, "total", src("source-a", "0.4"), src("source-b", "0.6"))
	}

	t.Run("ReplacingTheSources_Is422AndKeepsThem", func(t *testing.T) {
		combined := setup(t)

		refused := problemOf(t, put(t, "total", putBody(combined, src("source-c", "1"), src("sources-per-competitor", "1"))), fiber.StatusUnprocessableEntity)

		assert.Equal(t, "UpdateEntitlement.SourceIsPerResource", refused.Code)
		assert.Contains(t, refused.Detail, `"sources-per-competitor" counts per resource`)
		assert.Equal(t, []string{"source-a=0.4", "source-b=0.6"}, sourceSlugs(getEntitlement(t, "total").Sources), "nothing was written")
	})

	t.Run("AddingOneToTheSourcesItHas_Is422Too", func(t *testing.T) {
		combined := setup(t)

		refused := problemOf(t, put(t, "total", putBody(combined, src("source-a", "0.4"), src("source-b", "0.6"), src("sources-per-competitor", "1"))), fiber.StatusUnprocessableEntity)

		assert.Equal(t, "UpdateEntitlement.SourceIsPerResource", refused.Code)
		assert.Equal(t, []string{"source-a=0.4", "source-b=0.6"}, sourceSlugs(getEntitlement(t, "total").Sources), "nothing was written")
	})

	t.Run("APutThatKeepsTheSourcesItHasIsStillAccepted", func(t *testing.T) {
		combined := setup(t)
		body := putBody(combined, combined.Sources...)
		body["name"] = "Renamed"

		require.Equal(t, fiber.StatusNoContent, put(t, "total", body).StatusCode)

		assert.Equal(t, "Renamed", getEntitlement(t, "total").Name)
	})
}

func TestCreateCombinedEntitlement_ItCountsPerInstance(t *testing.T) {
	newSources := func(t *testing.T) {
		t.Helper()
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newSource(t, "source-a")
		newSource(t, "source-b")
	}

	t.Run("PerResource_Is422WithItsOwnCodeAndLeavesNothingBehind", func(t *testing.T) {
		newSources(t)
		payload := combinedPayload("total", src("source-a", "1"), src("source-b", "1"))
		payload.LimitScope = ptr.To(schema.LimitScopeResource)

		refused := problemOf(t, post(t, payload), fiber.StatusUnprocessableEntity)

		// Not CreateEntitlement.InvalidLimitScope, the 400 of a scope a type cannot carry: RESOURCE
		// is a valid scope for a NUMBER, and what is wrong is what it is combined with.
		assert.Equal(t, "CreateEntitlement.CombinedLimitScopeMustBeInstance", refused.Code)
		assert.Contains(t, refused.Detail, "omit limitScope or send INSTANCE")
		assert.Equal(t, 0, countCombined(t))
	})

	t.Run("IsToldBeforeTheSourcesAreRead", func(t *testing.T) {
		newSources(t)
		for name, sources := range map[string][]schema.EntitlementSource{
			"none":    nil,
			"one":     {src("source-a", "1")},
			"unknown": {src("source-a", "1"), src("no-such-source", "1")},
		} {
			t.Run(name, func(t *testing.T) {
				payload := combinedPayload("total", sources...)
				payload.LimitScope = ptr.To(schema.LimitScopeResource)

				refused := problemOf(t, post(t, payload), fiber.StatusUnprocessableEntity)

				assert.Equal(t, "CreateEntitlement.CombinedLimitScopeMustBeInstance", refused.Code)
			})
		}
	})

	t.Run("InstanceIsAccepted", func(t *testing.T) {
		newSources(t)
		payload := combinedPayload("total", src("source-a", "1"), src("source-b", "1"))
		payload.LimitScope = ptr.To(schema.LimitScopeInstance)

		created := commonfixture.AssertJSONResponse[schema.Entitlement](t, post(t, payload), fiber.StatusCreated)

		assert.Equal(t, schema.LimitScopeInstance, *created.LimitScope)
		assert.Equal(t, "INSTANCE", storedLimitScope(t, "total"))
	})

	t.Run("WithoutALimitScope_ReadsInstance", func(t *testing.T) {
		newSources(t)

		created := newCombined(t, "total", src("source-a", "1"), src("source-b", "1"))

		assert.Equal(t, schema.LimitScopeInstance, *created.LimitScope)
		assert.Equal(t, schema.LimitScopeInstance, *getEntitlement(t, "total").LimitScope)
		assert.Equal(t, "INSTANCE", storedLimitScope(t, "total"))
		assert.Equal(t, "COMBINED_USAGE", storedUsageSource(t, "total"))
	})

	t.Run("ACalculatedNumberMayStillCountPerResource", func(t *testing.T) {
		newSources(t)

		perResource := newSource(t, "per-resource", perResourceScope, func(e *schema.Entitlement) { e.UsageSource = ptr.To(schema.CalculatedUsage) })

		assert.Equal(t, schema.LimitScopeResource, *perResource.LimitScope)
		assert.Equal(t, "CALCULATED_USAGE", storedUsageSource(t, "per-resource"))
		assert.Equal(t, "RESOURCE", storedLimitScope(t, "per-resource"))
	})
}

// Neither limitScope nor usageSource can be edited, so an entitlement cannot be turned into one of
// the two states the rule forbids: a combined entitlement that counts per resource, and a
// per-resource entitlement that sums others. A PUT may leave them out or echo the stored one.
func TestUpdateEntitlement_NeitherForbiddenStateIsReachable(t *testing.T) {
	t.Run("ACombinedEntitlementCannotBeMovedToPerResource", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newSource(t, "source-a")
		newSource(t, "source-b")
		combined := newCombined(t, "total", src("source-a", "1"), src("source-b", "1"))
		body := putBody(combined, combined.Sources...)
		body["limitScope"] = "RESOURCE"

		refused := problemOf(t, put(t, "total", body), fiber.StatusBadRequest)

		assert.Equal(t, "UpdateEntitlement.ImmutableLimitScope", refused.Code)
		assert.Equal(t, "INSTANCE", storedLimitScope(t, "total"))
		assert.Equal(t, "COMBINED_USAGE", storedUsageSource(t, "total"))

		// Echoing the scope it has is no change.
		body["limitScope"] = "INSTANCE"
		assert.Equal(t, fiber.StatusNoContent, put(t, "total", body).StatusCode)
	})

	t.Run("APerResourceEntitlementCannotBecomeCombined", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newSource(t, "source-a")
		newSource(t, "source-b")
		perResource := newSource(t, "sources-per-competitor", perResourceScope)
		body := putBody(perResource, src("source-a", "1"), src("source-b", "1"))
		body["usageSource"] = "COMBINED_USAGE"
		body["limitScope"] = "RESOURCE"

		refused := problemOf(t, put(t, "sources-per-competitor", body), fiber.StatusBadRequest)

		assert.Equal(t, "UpdateEntitlement.ImmutableUsageSource", refused.Code)
		assert.Equal(t, "CALCULATED_USAGE", storedUsageSource(t, "sources-per-competitor"))
		assert.Equal(t, "RESOURCE", storedLimitScope(t, "sources-per-competitor"))
		assert.Equal(t, 0, countCombined(t))
	})

	t.Run("SourcesOnAPerResourceEntitlementAreRefusedAsOnAnyCalculatedOne", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newSource(t, "source-a")
		newSource(t, "source-b")
		perResource := newSource(t, "sources-per-competitor", perResourceScope)

		refused := problemOf(t, put(t, "sources-per-competitor", putBody(perResource, src("source-a", "1"), src("source-b", "1"))), fiber.StatusUnprocessableEntity)

		assert.Equal(t, "UpdateEntitlement.SourcesNotAllowed", refused.Code)
		assert.Equal(t, 0, countCombined(t))
	})
}
