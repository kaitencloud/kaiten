package features_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
)

func TestUnlinkFeatureFromEntitlement(t *testing.T) {
	t.Run("AnUnlink_EndsTheLinkKeepsTheCopyAndRecordsIt", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		entitlementID := newEntitlement(t, "seats")
		made := linkEntitlement(t, "csv-export", "seats")
		renameEntitlement(t, "seats", "Team seats")
		stored := storedEntitlement(t, "seats")
		mark := markOutbox(t)
		tick()

		response := call(t, http.MethodDelete, entitlementLinkPath("csv-export", "seats"), nil)
		require.Equal(t, http.StatusNoContent, response.StatusCode)

		require.Empty(t, linkedEntitlements(t, "csv-export", false), "a live list leaves it out")
		raw := answer(t, call(t, http.MethodGet, "/features/csv-export/entitlements?includeEnded=true", nil), http.StatusOK)
		ended := decode[[]schema.FeatureEntitlementLink](t, raw)
		require.Len(t, ended, 1)
		link := ended[0]
		require.Equal(t, made.ID, link.ID)
		require.Equal(t, schema.FeatureLinkedEntitlement{ID: &entitlementID, Slug: "seats", Name: "Team seats", Type: nil}, link.Entitlement,
			"the copy it kept at the instant it ended, and no type")
		requireSameInstant(t, made.LinkedAt, link.LinkedAt)
		require.NotNil(t, link.EndedAt)
		require.NotNil(t, link.EndedBy)
		require.Equal(t, testDb.DefaultData.UserID, link.EndedBy.ID)
		require.Equal(t, testDb.DefaultData.Name, link.EndedBy.Name)
		require.Equal(t, ptr.To(schema.LinkUnlinked), link.EndedAs)
		published := decode[[]map[string]any](t, raw)[0]["entitlement"].(map[string]any)
		require.Contains(t, published, "type", "an ended link publishes the type as null, not absent")
		require.Nil(t, published["type"])

		entry := latest(t, "csv-export")
		require.Equal(t, schema.KindEntitlementLink, entry.Kind)
		require.Equal(t, &schema.FeatureEntitlementLinkMove{
			Action:      schema.LinkUnlinked,
			Entitlement: schema.FeatureHistoryEntitlement{ID: &entitlementID, Slug: "seats", Name: "Team seats"},
		}, entry.EntitlementLink)
		require.Len(t, history(t, "csv-export"), 3)
		added := featureEventsSince(t, mark)
		requireEvents(t, added, events.FeatureLinkedEntitlementsChanged)
		changed := decode[schema.FeatureChanged](t, added[0].Data)
		require.Equal(t, entry, changed.Entry)
		require.Equal(t, getFeature(t, "csv-export"), *changed.Feature)
		requireSameInstant(t, *link.EndedAt, entry.OccurredAt, "the end and its entry")
		requireSameInstant(t, entry.OccurredAt, added[0].OccurredAt.Time, "the entry and its event")
		require.True(t, link.EndedAt.After(link.LinkedAt))
		require.Equal(t, stored, storedEntitlement(t, "seats"), "the entitlement is left as it is")
	})

	t.Run("AnUnlinkLeavesTheOtherFeaturesLinkOfTheEntitlement", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFeature(t, minimal("pdf-export"))
		newEntitlement(t, "seats")
		linkEntitlement(t, "csv-export", "seats")
		kept := linkEntitlement(t, "pdf-export", "seats")
		mark := markOutbox(t)

		unlinkEntitlement(t, "csv-export", "seats")

		require.Empty(t, linkedEntitlements(t, "csv-export", false))
		require.Equal(t, []schema.FeatureEntitlementLink{kept}, linkedEntitlements(t, "pdf-export", true))
		require.Len(t, history(t, "pdf-export"), 2)
		require.Len(t, featureEventsSince(t, mark), 1)
	})

	t.Run("ALinkAgainAfterAnUnlink_IsANewLink_AndTheEndedOneIsKept", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newEntitlement(t, "seats")
		first := linkEntitlement(t, "csv-export", "seats")
		unlinkEntitlement(t, "csv-export", "seats")
		mark := markOutbox(t)
		tick()

		second := linkEntitlement(t, "csv-export", "seats")

		require.NotEqual(t, first.ID, second.ID)
		require.Nil(t, second.EndedAt)
		requireEvents(t, featureEventsSince(t, mark), events.FeatureLinkedEntitlementsChanged)
		require.Equal(t, schema.LinkLinked, latest(t, "csv-export").EntitlementLink.Action)
		require.Equal(t, []schema.FeatureEntitlementLink{second}, linkedEntitlements(t, "csv-export", false))
		both := linkedEntitlements(t, "csv-export", true)
		require.Len(t, both, 2)
		require.Equal(t, second.ID, both[0].ID, "the live link first")
		require.Equal(t, first.ID, both[1].ID)
		require.NotNil(t, both[1].EndedAt, "the ended one is kept")
		require.Len(t, history(t, "csv-export"), 4)
	})

	t.Run("APairThatIsNotLinked_IsNotLinked_AndNothingIsWritten", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFeature(t, minimal("pdf-export"))
		newEntitlement(t, "seats")
		newEntitlement(t, "storage")
		newEntitlement(t, "never-linked")
		newEntitlementOn(t, testDb.DefaultData.OrganizationID, "all-credits", kindCombined)
		linkEntitlement(t, "pdf-export", "seats")
		linkEntitlement(t, "csv-export", "storage")
		unlinkEntitlement(t, "csv-export", "storage")
		rows := entitlementLinkRows(t, testDb.DefaultData.OrganizationID)
		mark := markOutbox(t)

		for name, c := range map[string]struct{ feature, entitlement string }{
			"AnEntitlementNeverLinked":                {"csv-export", "never-linked"},
			"AnEntitlementLinkedToAnotherFeatureOnly": {"csv-export", "seats"},
			"AnEntitlementThatWasUnlinkedFromIt":      {"csv-export", "storage"},
			"ACombinedEntitlement":                    {"csv-export", "all-credits"},
		} {
			t.Run(name, func(t *testing.T) {
				requireProblem(t, call(t, http.MethodDelete, entitlementLinkPath(c.feature, c.entitlement), nil), http.StatusNotFound, "UnlinkFeatureFromEntitlement.NotLinked")
			})
		}

		require.Equal(t, rows, entitlementLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Len(t, history(t, "csv-export"), 3)
		require.Len(t, history(t, "pdf-export"), 2)
		requireNoFeatureEventSince(t, mark)
	})

	t.Run("AnUnknownFeatureOrEntitlement_IsNotFound", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newEntitlement(t, "seats")
		linkEntitlement(t, "csv-export", "seats")
		rows := entitlementLinkRows(t, testDb.DefaultData.OrganizationID)
		mark := markOutbox(t)

		requireProblem(t, call(t, http.MethodDelete, entitlementLinkPath("pdf-export", "seats"), nil), http.StatusNotFound, "UnlinkFeatureFromEntitlement.NotFound")
		requireProblem(t, call(t, http.MethodDelete, entitlementLinkPath("pdf-export", "missing-entitlement"), nil), http.StatusNotFound, "UnlinkFeatureFromEntitlement.NotFound")
		requireProblem(t, call(t, http.MethodDelete, entitlementLinkPath("csv-export", "missing-entitlement"), nil), http.StatusNotFound, "UnlinkFeatureFromEntitlement.EntitlementNotFound")

		require.Equal(t, rows, entitlementLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Len(t, history(t, "csv-export"), 2)
		requireNoFeatureEventSince(t, mark)
	})
}
