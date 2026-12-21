package features_test

import (
	"bytes"
	"net/http"
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	entitlementevents "github.com/kaitencloud/kaiten/api/internal/modules/entitlements/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	organizationdb "github.com/kaitencloud/kaiten/api/internal/modules/organization/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

// TestDeletingALinkedEntitlement: a Feature never keeps an entitlement from
// being deleted, and a link is not a use of it. The deletion ends every
// Feature's link in its own transaction, and what each Feature's history and
// the outbox say of it is written there too.
func TestDeletingALinkedEntitlement(t *testing.T) {
	t.Run("EndsTheLink_RecordsIt_AndAnnouncesItBeforeTheEntitlementsOwnEvent", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		feature := newFeature(t, minimal("csv-export"))
		entitlementID := newEntitlement(t, "seats")
		made := linkEntitlement(t, "csv-export", "seats")
		renameEntitlement(t, "seats", "Team seats")
		mark := markOutbox(t)
		tick()

		require.Equal(t, http.StatusNoContent, deleteEntitlement(t, "seats").StatusCode)

		require.False(t, entitlementExists(t, "seats"))
		require.Empty(t, linkedEntitlements(t, "csv-export", false), "a live list leaves it out")
		ended := linkedEntitlements(t, "csv-export", true)
		require.Len(t, ended, 1)
		link := ended[0]
		require.Equal(t, made.ID, link.ID, "the same link, ended: not a new one")
		require.Equal(t, schema.FeatureLinkedEntitlement{ID: nil, Slug: "seats", Name: "Team seats", Type: nil}, link.Entitlement,
			"the copy it kept at the instant it ended, no entitlement any more and no type")
		requireSameInstant(t, made.LinkedAt, link.LinkedAt)
		require.NotNil(t, link.EndedAt)
		require.NotNil(t, link.EndedBy)
		require.Equal(t, testDb.DefaultData.UserID, link.EndedBy.ID)
		require.Equal(t, testDb.DefaultData.Name, link.EndedBy.Name)
		require.Equal(t, ptr.To(schema.LinkDeleted), link.EndedAs)

		entry := latest(t, "csv-export")
		require.Equal(t, schema.KindEntitlementLink, entry.Kind)
		require.Equal(t, &schema.FeatureEntitlementLinkMove{
			Action:      schema.LinkDeleted,
			Entitlement: schema.FeatureHistoryEntitlement{ID: nil, Slug: "seats", Name: "Team seats"},
		}, entry.EntitlementLink, "the names of the instant, with no id now the entitlement is gone")
		require.Len(t, history(t, "csv-export"), 3, "its creation, the link and its end")
		var entryIDs []*uuid.UUID
		rows, err := testServer.Dependencies.DB.Query(t.Context(),
			`SELECT entitlement_id FROM feature_history WHERE feature_id = $1 AND kind = 'ENTITLEMENT_LINK'`, feature.ID)
		require.NoError(t, err)
		for rows.Next() {
			var id *uuid.UUID
			require.NoError(t, rows.Scan(&id))
			entryIDs = append(entryIDs, id)
		}
		rows.Close()
		require.Equal(t, []*uuid.UUID{nil, nil}, entryIDs, "both entries lose the id")

		require.Equal(t, []string{events.FeatureLinkedEntitlementsChanged.Name, entitlementevents.EntitlementDeleted.Name}, eventNamesInOrderSince(t, mark),
			"the Feature's event first, then the entitlement's own")
		added := featureModuleEventsSince(t, mark)
		requireEvents(t, added, events.FeatureLinkedEntitlementsChanged)
		changed := decode[schema.FeatureChanged](t, added[0].Data)
		require.Equal(t, entry.ID, changed.Entry.ID)
		require.Equal(t, schema.LinkDeleted, changed.Entry.EntitlementLink.Action)
		require.Equal(t, ptr.To(entitlementID), changed.Entry.EntitlementLink.Entitlement.ID, "the entitlement still existed when it was announced")
		require.Equal(t, getFeature(t, "csv-export"), *changed.Feature)
		requireSameInstant(t, *link.EndedAt, entry.OccurredAt, "the end and its entry")
		requireSameInstant(t, entry.OccurredAt, added[0].OccurredAt.Time, "the entry and its event")
		require.True(t, link.EndedAt.After(link.LinkedAt))
	})

	t.Run("AnEntitlementLinkedToThreeFeatures_EndsThreeLinks_ThreeEntriesAndThreeEventsInTheOrderOfTheIds", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		var features []schema.Feature
		for _, slug := range []string{"csv-export", "pdf-export", "sso", "audit-log"} {
			features = append(features, newFeature(t, minimal(slug)))
		}
		newEntitlement(t, "seats")
		newEntitlement(t, "storage")
		for _, slug := range []string{"csv-export", "pdf-export", "sso"} {
			linkEntitlement(t, slug, "seats")
		}
		linkEntitlement(t, "csv-export", "storage")
		unlinkedFeatureBefore := featureRow(t, testDb.DefaultData.OrganizationID, "audit-log")
		storageLinkBefore := linkNamed(t, "csv-export", "storage")
		mark := markOutbox(t)
		tick()

		require.Equal(t, http.StatusNoContent, deleteEntitlement(t, "seats").StatusCode)

		var wantOrder []uuid.UUID
		var instants []string
		for _, feature := range features[:3] {
			wantOrder = append(wantOrder, feature.ID)
			ended := linkedEntitlements(t, feature.Slug, true)
			link := ended[len(ended)-1]
			require.Equal(t, "seats", link.Entitlement.Slug)
			require.Equal(t, ptr.To(schema.LinkDeleted), link.EndedAs, feature.Slug)
			require.Equal(t, schema.LinkDeleted, latest(t, feature.Slug).EntitlementLink.Action, feature.Slug)
			entriesOf := 3
			if feature.Slug == "csv-export" {
				entriesOf = 4 // and the link of the other entitlement
			}
			require.Len(t, history(t, feature.Slug), entriesOf, feature.Slug)
			instants = append(instants, link.EndedAt.String())
			requireSameInstant(t, *link.EndedAt, latest(t, feature.Slug).OccurredAt)
		}
		require.Len(t, slices.Compact(instants), 1, "one instant for the whole deletion")
		slices.SortFunc(wantOrder, func(a, b uuid.UUID) int { return bytes.Compare(a[:], b[:]) })

		require.Equal(t, []string{
			events.FeatureLinkedEntitlementsChanged.Name, events.FeatureLinkedEntitlementsChanged.Name, events.FeatureLinkedEntitlementsChanged.Name,
			entitlementevents.EntitlementDeleted.Name,
		}, eventNamesInOrderSince(t, mark))
		announced := ordered(t, mark)
		require.Equal(t, wantOrder, announced, "the Features are handled, and so locked, in the order of their ids")

		require.Equal(t, unlinkedFeatureBefore, featureRow(t, testDb.DefaultData.OrganizationID, "audit-log"))
		require.Len(t, history(t, "audit-log"), 1, "a Feature that was not linked has nothing new")
		require.Equal(t, storageLinkBefore, linkNamed(t, "csv-export", "storage"), "another entitlement's link is left as it is")
	})

	t.Run("AnEntitlementWhoseLinkWasUnlinked_WritesNothingForTheFeature", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		feature := newFeature(t, minimal("csv-export"))
		newEntitlement(t, "seats")
		linkEntitlement(t, "csv-export", "seats")
		unlinkEntitlement(t, "csv-export", "seats")
		featureBefore := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		entries := historyRows(t, feature.ID)
		before := linkedEntitlements(t, "csv-export", true)
		mark := markOutbox(t)

		require.Equal(t, http.StatusNoContent, deleteEntitlement(t, "seats").StatusCode)

		require.Equal(t, featureBefore, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Equal(t, entries, historyRows(t, feature.ID), "no entry for a link that had ended")
		require.Empty(t, featureModuleEventsSince(t, mark))
		require.Equal(t, []string{entitlementevents.EntitlementDeleted.Name}, eventNamesInOrderSince(t, mark))
		after := linkedEntitlements(t, "csv-export", true)
		require.Len(t, after, 1)
		require.Equal(t, before[0].Entitlement.Slug, after[0].Entitlement.Slug, "the ended link keeps its copy")
		require.Equal(t, before[0].Entitlement.Name, after[0].Entitlement.Name)
		require.Nil(t, after[0].Entitlement.ID, "and loses the entitlement's id")
		require.Equal(t, before[0].EndedAt, after[0].EndedAt)
		require.Equal(t, ptr.To(schema.LinkUnlinked), after[0].EndedAs, "still ended by the unlink")
	})

	t.Run("AnEntitlementNoFeatureIsLinkedTo_WritesNothingForAnyFeature", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		feature := newFeature(t, minimal("csv-export"))
		newEntitlement(t, "seats")
		newEntitlement(t, "storage")
		linkEntitlement(t, "csv-export", "storage")
		featureBefore := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		entries := historyRows(t, feature.ID)
		links := entitlementLinkRows(t, testDb.DefaultData.OrganizationID)
		mark := markOutbox(t)

		require.Equal(t, http.StatusNoContent, deleteEntitlement(t, "seats").StatusCode)

		require.False(t, entitlementExists(t, "seats"))
		require.Equal(t, featureBefore, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Equal(t, entries, historyRows(t, feature.ID))
		require.Equal(t, links, entitlementLinkRows(t, testDb.DefaultData.OrganizationID), "another entitlement's link is left as it is")
		require.Empty(t, featureModuleEventsSince(t, mark))
		require.Equal(t, []string{entitlementevents.EntitlementDeleted.Name}, eventNamesInOrderSince(t, mark))
	})

	t.Run("AnEntitlementALicenseGrants_IsRefused_AndItsLinksStayLive", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		first := newFeature(t, minimal("csv-export"))
		second := newFeature(t, minimal("pdf-export"))
		newEntitlement(t, "seats")
		linkEntitlement(t, "csv-export", "seats")
		linkEntitlement(t, "pdf-export", "seats")
		grantEntitlementByALicense(t, "seats")
		firstBefore := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		secondBefore := featureRow(t, testDb.DefaultData.OrganizationID, "pdf-export")
		entries := historyRows(t, first.ID) + historyRows(t, second.ID)
		links := entitlementLinkRows(t, testDb.DefaultData.OrganizationID)
		entitlementBefore := storedEntitlement(t, "seats")
		listed := linkedEntitlements(t, "csv-export", true)
		mark := markOutbox(t)

		problem := requireProblem(t, deleteEntitlement(t, "seats"), http.StatusConflict, "DeleteEntitlement.InUseConflict")

		require.NotEmpty(t, problem.Detail)
		require.Equal(t, entitlementBefore, storedEntitlement(t, "seats"))
		require.Equal(t, links, entitlementLinkRows(t, testDb.DefaultData.OrganizationID), "every link is as it was, live")
		require.Equal(t, listed, linkedEntitlements(t, "csv-export", true))
		require.Nil(t, listed[0].EndedAt)
		require.Equal(t, firstBefore, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Equal(t, secondBefore, featureRow(t, testDb.DefaultData.OrganizationID, "pdf-export"))
		require.Equal(t, entries, historyRows(t, first.ID)+historyRows(t, second.ID), "no entry")
		require.Empty(t, eventNamesInOrderSince(t, mark), "no event of the Features, none of the entitlement's")
	})

	t.Run("AnEntitlementThatIsASourceOfACombinedOne_IsRefused_AndItsLinkStaysLive", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		feature := newFeature(t, minimal("csv-export"))
		sourceID := newEntitlement(t, "seats")
		linkEntitlement(t, "csv-export", "seats")
		makeASourceOf(t, sourceID, "all-usage")
		featureBefore := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		entries := historyRows(t, feature.ID)
		links := entitlementLinkRows(t, testDb.DefaultData.OrganizationID)
		mark := markOutbox(t)

		requireProblem(t, deleteEntitlement(t, "seats"), http.StatusConflict, "DeleteEntitlement.InUseConflict")

		require.True(t, entitlementExists(t, "seats"))
		require.Equal(t, links, entitlementLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Equal(t, featureBefore, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Equal(t, entries, historyRows(t, feature.ID))
		require.Empty(t, eventNamesInOrderSince(t, mark))
	})

	t.Run("TheRefusalDoesNotCountALink", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newEntitlement(t, "seats")
		linkEntitlement(t, "csv-export", "seats")
		grantEntitlementByALicense(t, "seats")

		problem := requireProblem(t, deleteEntitlement(t, "seats"), http.StatusConflict, "DeleteEntitlement.InUseConflict")

		require.Len(t, problem.Errors, 1)
		counts, ok := problem.Errors[0].Value.(map[string]any)
		require.True(t, ok)
		require.Equal(t, map[string]any{
			"licenseGrants": float64(1), "licensePrices": float64(0), "addonPrices": float64(0),
			"addonGrants": float64(0), "boostGrants": float64(0), "combinedEntitlements": float64(0),
		}, counts, "what holds it: the license, and no Feature")
	})

	t.Run("AnUnknownEntitlement_IsNotFound_AndNothingIsWritten", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newEntitlement(t, "seats")
		linkEntitlement(t, "csv-export", "seats")
		links := entitlementLinkRows(t, testDb.DefaultData.OrganizationID)
		mark := markOutbox(t)

		requireProblem(t, deleteEntitlement(t, "no-such-entitlement"), http.StatusNotFound, "DeleteEntitlement.NotFound")

		require.Equal(t, links, entitlementLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Empty(t, eventNamesInOrderSince(t, mark))
	})

	t.Run("AFormerMember_CannotBeTheAuthorOfTheEnd_AndTheEntitlementStays", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		feature := newFeature(t, minimal("csv-export"))
		newEntitlement(t, "seats")
		linkEntitlement(t, "csv-export", "seats")
		featureBefore := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		entries := historyRows(t, feature.ID)
		links := entitlementLinkRows(t, testDb.DefaultData.OrganizationID)
		entitlementBefore := storedEntitlement(t, "seats")
		mark := markOutbox(t)
		_, err := organizationdb.New(testServer.Dependencies.DB).DeleteUserOnOrganization(t.Context(), organizationdb.DeleteUserOnOrganizationParams{
			UserID:         testDb.DefaultData.UserID,
			OrganizationID: testDb.DefaultData.OrganizationID,
		})
		require.NoError(t, err)

		requireProblem(t, deleteEntitlement(t, "seats"), http.StatusForbidden, "CurrentUser.NotInOrganization")

		require.Equal(t, entitlementBefore, storedEntitlement(t, "seats"), "the entitlement was not deleted")
		require.Equal(t, links, entitlementLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Equal(t, featureBefore, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Equal(t, entries, historyRows(t, feature.ID))
		require.Empty(t, eventNamesInOrderSince(t, mark))
	})

	t.Run("AnotherOrganizationsLinksAreNeverTouched", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		neighbour, theirServer := newNeighbourOrganization(t)
		theirFeature := newFeatureOn(t, theirServer, minimal("sso"))
		newEntitlementOn(t, neighbour, "shared-slug", kindNumber)
		newEntitlementOn(t, neighbour, "their-entitlement", kindNumber)
		callOn(t, theirServer, http.MethodPut, entitlementLinkPath("sso", "shared-slug"), nil)
		callOn(t, theirServer, http.MethodPut, entitlementLinkPath("sso", "their-entitlement"), nil)
		newFeature(t, minimal("csv-export"))
		newEntitlement(t, "shared-slug")
		linkEntitlement(t, "csv-export", "shared-slug")
		theirRows := entitlementLinkRows(t, neighbour)
		theirEntries := historyRows(t, theirFeature.ID)

		t.Run("TheSameSlugEndsOnlyOurLink", func(t *testing.T) {
			require.Equal(t, http.StatusNoContent, deleteEntitlement(t, "shared-slug").StatusCode)

			require.Equal(t, theirRows, entitlementLinkRows(t, neighbour))
			require.Equal(t, theirEntries, historyRows(t, theirFeature.ID))
			require.Equal(t, ptr.To(schema.LinkDeleted), linkedEntitlements(t, "csv-export", true)[0].EndedAs)
			theirs := commonfixture.AssertJSONResponse[[]schema.FeatureEntitlementLink](t,
				callOn(t, theirServer, http.MethodGet, "/features/sso/entitlements", nil), http.StatusOK)
			require.Len(t, theirs, 2)
			for _, link := range theirs {
				require.Nil(t, link.EndedAt, "theirs are live")
			}
		})

		t.Run("AnEntitlementOnlyTheyHave_IsNotFoundForUs", func(t *testing.T) {
			requireProblem(t, deleteEntitlement(t, "their-entitlement"), http.StatusNotFound, "DeleteEntitlement.NotFound")
			require.Equal(t, theirRows, entitlementLinkRows(t, neighbour))
		})
	})
}

// linkNamed is a Feature's link to the entitlement of that slug, live or ended.
func linkNamed(t *testing.T, feature, entitlement string) schema.FeatureEntitlementLink {
	t.Helper()
	for _, link := range linkedEntitlements(t, feature, true) {
		if link.Entitlement.Slug == entitlement {
			return link
		}
	}
	t.Fatalf("%s has no link to %s", feature, entitlement)
	return schema.FeatureEntitlementLink{}
}

// ordered is the id of the Feature each event of the Features module announced
// since mark, in the order the events were written.
func ordered(t *testing.T, mark outboxMark) []uuid.UUID {
	t.Helper()
	rows, err := testServer.Dependencies.DB.Query(t.Context(),
		`SELECT id, event_type, data FROM outbox_events WHERE organization_id = $1 ORDER BY ctid`, testDb.DefaultData.OrganizationID)
	require.NoError(t, err)
	defer rows.Close()
	var ids []uuid.UUID
	for rows.Next() {
		var id uuid.UUID
		var eventType string
		var data []byte
		require.NoError(t, rows.Scan(&id, &eventType, &data))
		if mark[id] || eventType != events.FeatureLinkedEntitlementsChanged.Type {
			continue
		}
		changed := decode[schema.FeatureChanged](t, data)
		ids = append(ids, changed.Feature.ID)
	}
	require.NoError(t, rows.Err())
	return ids
}
