package features_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage/aitest"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
	"github.com/kaitencloud/kaiten/api/tests"
)

func TestLinkFeatureToEntitlement(t *testing.T) {
	t.Run("ALink_RecordsTheLinkItsEntryAndItsEventAtOneInstant", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		entitlementID := newEntitlement(t, "seats")
		before := getFeature(t, "csv-export")
		row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		stored := storedEntitlement(t, "seats")
		mark := markOutbox(t)
		tick()

		raw := answer(t, putEntitlementLink(t, "csv-export", "seats"), http.StatusOK)

		link := decode[schema.FeatureEntitlementLink](t, raw)
		require.Equal(t, schema.FeatureLinkedEntitlement{ID: &entitlementID, Slug: "seats", Name: "Entitlement seats", Type: ptr.To("NUMBER")}, link.Entitlement)
		require.Equal(t, testDb.DefaultData.UserID, link.LinkedBy.ID)
		require.Equal(t, testDb.DefaultData.Name, link.LinkedBy.Name)
		require.Nil(t, link.EndedAt)
		require.Nil(t, link.EndedBy)
		require.Nil(t, link.EndedAs)
		for _, key := range []string{"endedAt", "endedBy", "endedAs"} {
			require.Contains(t, members(t, raw), key, "a live link publishes %s as null, not absent", key)
			require.Nil(t, members(t, raw)[key])
		}
		require.NotContains(t, members(t, raw), "role", "an entitlement link has no role")
		require.True(t, link.LinkedAt.After(before.CreatedAt))
		require.Equal(t, []schema.FeatureEntitlementLink{link}, linkedEntitlements(t, "csv-export", false))

		entry := latest(t, "csv-export")
		require.Equal(t, schema.KindEntitlementLink, entry.Kind)
		require.Equal(t, &schema.FeatureEntitlementLinkMove{
			Action:      schema.LinkLinked,
			Entitlement: schema.FeatureHistoryEntitlement{ID: &entitlementID, Slug: "seats", Name: "Entitlement seats"},
		}, entry.EntitlementLink)
		require.Nil(t, entry.Stage)
		require.Nil(t, entry.Target)
		require.Nil(t, entry.FlagLink)
		require.Nil(t, entry.Note)
		require.Equal(t, testDb.DefaultData.UserID, entry.By.ID)
		require.Len(t, history(t, "csv-export"), 2)
		items := members(t, answer(t, call(t, http.MethodGet, "/features/csv-export/history", nil), http.StatusOK))["items"].([]any)
		require.Contains(t, items[0], "entitlementLink")
		require.NotContains(t, items[0], "flagLink")

		added := featureEventsSince(t, mark)
		requireEvents(t, added, events.FeatureLinkedEntitlementsChanged)
		changed := decode[schema.FeatureChanged](t, added[0].Data)
		require.Equal(t, entry, changed.Entry)
		require.Equal(t, getFeature(t, "csv-export"), *changed.Feature)
		requireSameInstant(t, link.LinkedAt, entry.OccurredAt, "the link and its entry")
		requireSameInstant(t, entry.OccurredAt, added[0].OccurredAt.Time, "the entry and its event")

		require.Equal(t, before, getFeature(t, "csv-export"), "a link does not touch the Feature")
		require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Equal(t, stored, storedEntitlement(t, "seats"), "nor the entitlement")
	})

	t.Run("EveryTypeButACombinedOneCanBeLinked", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		for slug, kind := range map[string]entitlementKind{
			"sso": kindBoolean, "seats": kindNumber, "theme": kindConfig, "projects": kindPerResource,
		} {
			newEntitlementOn(t, testDb.DefaultData.OrganizationID, slug, kind)
		}

		// A per-resource entitlement is a NUMBER, counted per resource.
		for slug, want := range map[string]string{"sso": "BOOLEAN", "seats": "NUMBER", "theme": "CONFIG", "projects": "NUMBER"} {
			require.Equal(t, ptr.To(want), linkEntitlement(t, "csv-export", slug).Entitlement.Type, slug)
		}
		require.ElementsMatch(t, []string{"sso", "seats", "theme", "projects"}, entitlementSlugs(linkedEntitlements(t, "csv-export", false)))
		require.Equal(t, 4, entitlementLinkEntries(t))
	})

	t.Run("TheSameLinkAgain_AnswersItAndWritesNothing", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newEntitlement(t, "seats")
		link := linkEntitlement(t, "csv-export", "seats")
		rows := entitlementLinkRows(t, testDb.DefaultData.OrganizationID)
		entries := history(t, "csv-export")
		mark := markOutbox(t)
		tick()

		again := linkEntitlement(t, "csv-export", "seats")

		require.Equal(t, link, again, "the link as it is: same id, same date")
		require.Equal(t, rows, entitlementLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Equal(t, entries, history(t, "csv-export"))
		requireNoFeatureEventSince(t, mark)
	})

	t.Run("AnEntitlementCanBeLinkedToSeveralFeatures_AndAFeatureToSeveralEntitlements", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFeature(t, minimal("pdf-export"))
		newEntitlement(t, "seats")
		newEntitlement(t, "storage")
		tick()
		first := linkEntitlement(t, "csv-export", "seats")
		tick()
		second := linkEntitlement(t, "pdf-export", "seats")
		tick()
		third := linkEntitlement(t, "csv-export", "storage")

		require.NotEqual(t, first.ID, second.ID)
		require.Equal(t, []schema.FeatureEntitlementLink{second}, linkedEntitlements(t, "pdf-export", false), "the second Feature holds it as well")
		require.Equal(t, []schema.FeatureEntitlementLink{third, first}, linkedEntitlements(t, "csv-export", false), "newest first")
		require.Equal(t, 3, entitlementLinkEntries(t))
		require.Len(t, history(t, "csv-export"), 3)
		require.Len(t, history(t, "pdf-export"), 2)
	})

	t.Run("AnUnknownFeature_IsNotFound", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newEntitlement(t, "seats")
		mark := markOutbox(t)

		requireProblem(t, putEntitlementLink(t, "pdf-export", "seats"), http.StatusNotFound, "LinkFeatureToEntitlement.NotFound")
		requireProblem(t, putEntitlementLink(t, "pdf-export", "missing-entitlement"), http.StatusNotFound, "LinkFeatureToEntitlement.NotFound")

		require.Equal(t, "[]", entitlementLinkRows(t, testDb.DefaultData.OrganizationID))
		requireNoFeatureEventSince(t, mark)
	})

	t.Run("AnUnknownEntitlement_IsNotFound_AndNothingIsWritten", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newEntitlement(t, "seats")
		row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		mark := markOutbox(t)

		requireProblem(t, putEntitlementLink(t, "csv-export", "missing-entitlement"), http.StatusNotFound, "LinkFeatureToEntitlement.EntitlementNotFound")

		require.Equal(t, "[]", entitlementLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Len(t, history(t, "csv-export"), 1)
		requireNoFeatureEventSince(t, mark)
	})

	t.Run("ACombinedEntitlement_IsRefused_AndNothingIsWritten", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newEntitlementOn(t, testDb.DefaultData.OrganizationID, "all-credits", kindCombined)
		row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		mark := markOutbox(t)

		requireProblem(t, putEntitlementLink(t, "csv-export", "all-credits"), http.StatusUnprocessableEntity, "LinkFeatureToEntitlement.EntitlementIsCombined")

		require.Equal(t, "[]", entitlementLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Len(t, history(t, "csv-export"), 1)
		require.Empty(t, linkedEntitlements(t, "csv-export", true))
		requireNoFeatureEventSince(t, mark)
	})

	t.Run("AnAICreditEntitlement_IsLinkedAsTheEntitlementRoutesOfferIt", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newEntitlementOn(t, testDb.DefaultData.OrganizationID, "ai-credits", kindAICredit)
		row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		mark := markOutbox(t)
		withAI := tests.NewTestServer(testDb, tests.TestServerOptions{PlatformFlags: aitest.Flags(true)})
		t.Cleanup(func() { require.NoError(t, withAI.Close()) })

		// While AI is off the entitlement routes answer 403 AIUsage.Disabled
		// for such an entitlement, and so does a link.
		requireProblem(t, putEntitlementLink(t, "csv-export", "ai-credits"), http.StatusForbidden, "AIUsage.Disabled")
		require.Equal(t, "[]", entitlementLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Len(t, history(t, "csv-export"), 1)
		requireNoFeatureEventSince(t, mark)

		// While it is on it is any other NUMBER-family entitlement.
		link := decodeEntitlementLink(t, callOn(t, withAI, http.MethodPut, entitlementLinkPath("csv-export", "ai-credits"), nil))
		require.Equal(t, ptr.To("NUMBER_AI_CREDIT"), link.Entitlement.Type)
		requireEvents(t, featureEventsSince(t, mark), events.FeatureLinkedEntitlementsChanged)

		// Switched off again, the pair can be neither set nor ended.
		rows := entitlementLinkRows(t, testDb.DefaultData.OrganizationID)
		requireProblem(t, putEntitlementLink(t, "csv-export", "ai-credits"), http.StatusForbidden, "AIUsage.Disabled")
		requireProblem(t, call(t, http.MethodDelete, entitlementLinkPath("csv-export", "ai-credits"), nil), http.StatusForbidden, "AIUsage.Disabled")
		require.Equal(t, rows, entitlementLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Len(t, featureEventsSince(t, mark), 1)
	})

	t.Run("ARenamedEntitlement_StaysLinked_AndTheEntryKeepsTheNameItWasMadeWith", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		entitlementID := newEntitlement(t, "seats")
		made := linkEntitlement(t, "csv-export", "seats")

		renameEntitlement(t, "seats", "Team seats")

		links := linkedEntitlements(t, "csv-export", false)
		require.Len(t, links, 1)
		require.Equal(t, made.ID, links[0].ID)
		require.Equal(t, schema.FeatureLinkedEntitlement{ID: &entitlementID, Slug: "seats", Name: "Team seats", Type: ptr.To("NUMBER")}, links[0].Entitlement,
			"a live link reads its entitlement's name")
		require.Equal(t, schema.FeatureHistoryEntitlement{ID: &entitlementID, Slug: "seats", Name: "Entitlement seats"}, latest(t, "csv-export").EntitlementLink.Entitlement,
			"the entry says what the entitlement was called then")

		// The slug cannot change, so the pair is still addressed by it.
		mark := markOutbox(t)
		require.Equal(t, links[0], linkEntitlement(t, "csv-export", "seats"))
		requireNoFeatureEventSince(t, mark)

		unlinkEntitlement(t, "csv-export", "seats")
		require.Equal(t, schema.FeatureHistoryEntitlement{ID: &entitlementID, Slug: "seats", Name: "Team seats"}, latest(t, "csv-export").EntitlementLink.Entitlement,
			"a later fact names the entitlement as it is called then")
	})

	t.Run("AnArchivedFeatureCanStillChangeItsLinks", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newEntitlement(t, "seats")
		moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Archived})

		linkEntitlement(t, "csv-export", "seats")
		unlinkEntitlement(t, "csv-export", "seats")

		require.Equal(t, schema.Archived, getFeature(t, "csv-export").Stage)
	})

	t.Run("ALinkNeverMakesAFeatureUndeletable", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		created := newFeature(t, minimal("csv-export"))
		newEntitlement(t, "seats")
		linkEntitlement(t, "csv-export", "seats")
		require.True(t, getFeature(t, "csv-export").Deletable)

		require.Equal(t, http.StatusNoContent, call(t, http.MethodDelete, "/features/csv-export", nil).StatusCode)

		require.Zero(t, historyRows(t, created.ID), "its history went with it")
		require.Equal(t, "[]", entitlementLinkRows(t, testDb.DefaultData.OrganizationID), "and so did its links")
	})
}
