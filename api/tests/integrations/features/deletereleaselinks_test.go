package features_test

import (
	"bytes"
	"net/http"
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	organizationdb "github.com/kaitencloud/kaiten/api/internal/modules/organization/infrastructure/db"
	releaseevents "github.com/kaitencloud/kaiten/api/internal/modules/releases/events"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
	"github.com/kaitencloud/kaiten/api/tests"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

// TestDeletingANamedRelease: naming a Release for a Feature never keeps it from
// being deleted. The deletion ends every live entry naming it in its own
// transaction, and what each Feature's history and the outbox say of it is
// written there too.
func TestDeletingANamedRelease(t *testing.T) {
	t.Run("EndsTheEntry_RecordsIt_AndAnnouncesItBeforeTheReleasesOwnEvent", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		feature := newFeature(t, minimal("csv-export"))
		release := newRelease(t, "v2-4-0", "2.4.0")
		made := linkRelease(t, "csv-export", "v2-4-0")
		mark := markOutbox(t)
		tick()

		require.Equal(t, http.StatusNoContent, deleteRelease(t, "v2-4-0").StatusCode)

		require.False(t, releaseExists(t, "v2-4-0"))
		require.Empty(t, linkedReleases(t, "csv-export", false), "a live list leaves it out")
		ended := linkedReleases(t, "csv-export", true)
		require.Len(t, ended, 1)
		link := ended[0]
		require.Equal(t, made.ID, link.ID, "the same entry, ended: not a new one")
		require.Equal(t, schema.FeatureRelease{ID: nil, Slug: "v2-4-0", Version: "2.4.0"}, link.Release,
			"the slug and the version it kept, and no Release any more")
		requireSameInstant(t, made.LinkedAt, link.LinkedAt)
		require.NotNil(t, link.EndedAt)
		require.NotNil(t, link.EndedBy)
		require.Equal(t, testDb.DefaultData.UserID, link.EndedBy.ID)
		require.Equal(t, testDb.DefaultData.Name, link.EndedBy.Name)
		require.Equal(t, ptr.To(schema.LinkDeleted), link.EndedAs)

		entry := latest(t, "csv-export")
		require.Equal(t, schema.KindCarried, entry.Kind)
		require.Equal(t, &schema.FeatureCarriedMove{
			Action:  schema.LinkDeleted,
			Release: &schema.FeatureRelease{ID: nil, Slug: "v2-4-0", Version: "2.4.0"},
		}, entry.Carried, "the Release as it was, with no id now it is gone")
		require.Len(t, history(t, "csv-export"), 3, "its creation, the naming and the end")
		require.Equal(t, []*uuid.UUID{nil, nil}, historyReleaseIDs(t, feature.ID), "both entries lose the id")

		require.Equal(t, []string{events.FeatureCarriedChanged.Name, releaseevents.ReleaseDeleted.Name}, eventNamesInOrderSince(t, mark),
			"the Feature's event first, then the Release's own")
		added := featureModuleEventsSince(t, mark)
		requireEvents(t, added, events.FeatureCarriedChanged)
		changed := decode[schema.FeatureChanged](t, added[0].Data)
		require.Equal(t, entry.ID, changed.Entry.ID)
		require.Equal(t, schema.LinkDeleted, changed.Entry.Carried.Action)
		require.Equal(t, ptr.To(release.ID), changed.Entry.Carried.Release.ID, "the Release still existed when it was announced")
		require.Equal(t, getFeature(t, "csv-export"), *changed.Feature)
		requireSameInstant(t, *link.EndedAt, entry.OccurredAt, "the end and its entry")
		requireSameInstant(t, entry.OccurredAt, added[0].OccurredAt.Time, "the entry and its event")
		require.True(t, link.EndedAt.After(link.LinkedAt))
	})

	t.Run("AReleaseNamedForTwoFeatures_EndsBothEntries_InTheOrderOfTheIds", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		var features []schema.Feature
		for _, slug := range []string{"csv-export", "pdf-export", "sso", "audit-log"} {
			features = append(features, newFeature(t, minimal(slug)))
		}
		newRelease(t, "v2-4-0", "2.4.0")
		newRelease(t, "v2-5-0", "2.5.0")
		linkRelease(t, "csv-export", "v2-4-0")
		linkRelease(t, "pdf-export", "v2-4-0")
		linkRelease(t, "sso", "v2-4-0")
		unlinkRelease(t, "sso", "v2-4-0")
		other := linkRelease(t, "csv-export", "v2-5-0")
		withdrawn := linkedReleases(t, "sso", true)[0]
		ssoEntries := len(history(t, "sso"))
		auditRow := featureRow(t, testDb.DefaultData.OrganizationID, "audit-log")
		mark := markOutbox(t)
		tick()

		require.Equal(t, http.StatusNoContent, deleteRelease(t, "v2-4-0").StatusCode)

		var wantOrder []uuid.UUID
		var instants []string
		for _, feature := range features[:2] {
			wantOrder = append(wantOrder, feature.ID)
			ended := linkedReleases(t, feature.Slug, true)
			link := ended[len(ended)-1]
			require.Equal(t, "v2-4-0", link.Release.Slug, feature.Slug)
			require.Equal(t, ptr.To(schema.LinkDeleted), link.EndedAs, feature.Slug)
			require.Equal(t, schema.LinkDeleted, latest(t, feature.Slug).Carried.Action, feature.Slug)
			requireSameInstant(t, *link.EndedAt, latest(t, feature.Slug).OccurredAt)
			instants = append(instants, link.EndedAt.String())
		}
		require.Len(t, slices.Compact(instants), 1, "one instant for the whole deletion")
		slices.SortFunc(wantOrder, func(a, b uuid.UUID) int { return bytes.Compare(a[:], b[:]) })
		require.Equal(t, []string{events.FeatureCarriedChanged.Name, events.FeatureCarriedChanged.Name, releaseevents.ReleaseDeleted.Name},
			eventNamesInOrderSince(t, mark))
		require.Equal(t, wantOrder, announcedCarried(t, mark), "one event per Feature, in the order of their ids")

		sso := linkedReleases(t, "sso", true)
		require.Len(t, sso, 1)
		require.Equal(t, ptr.To(schema.LinkUnlinked), sso[0].EndedAs, "still ended by the withdrawal")
		require.Equal(t, withdrawn.EndedAt, sso[0].EndedAt)
		require.Nil(t, sso[0].Release.ID, "and loses the Release's id")
		require.Len(t, history(t, "sso"), ssoEntries, "no entry for a naming that had ended")
		require.Equal(t, auditRow, featureRow(t, testDb.DefaultData.OrganizationID, "audit-log"))
		require.Len(t, history(t, "audit-log"), 1, "a Feature the Release was not named for has nothing new")
		require.Equal(t, []schema.FeatureReleaseLink{other}, linkedReleases(t, "csv-export", false), "another Release's entry is left as it is")
	})

	t.Run("AReleaseWhoseEntriesHaveAllEnded_WritesNothingForTheFeatures", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		feature := newFeature(t, minimal("csv-export"))
		newRelease(t, "v2-4-0", "2.4.0")
		linkRelease(t, "csv-export", "v2-4-0")
		unlinkRelease(t, "csv-export", "v2-4-0")
		before := linkedReleases(t, "csv-export", true)
		row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		entries := historyRows(t, feature.ID)
		mark := markOutbox(t)

		require.Equal(t, http.StatusNoContent, deleteRelease(t, "v2-4-0").StatusCode)

		require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Equal(t, entries, historyRows(t, feature.ID))
		require.Empty(t, featureModuleEventsSince(t, mark))
		require.Equal(t, []string{releaseevents.ReleaseDeleted.Name}, eventNamesInOrderSince(t, mark))
		after := linkedReleases(t, "csv-export", true)
		require.Len(t, after, 1)
		require.Nil(t, after[0].Release.ID, "the ended entry loses the id")
		require.Equal(t, "v2-4-0", after[0].Release.Slug, "and keeps its copy")
		require.Equal(t, "2.4.0", after[0].Release.Version)
		require.Equal(t, before[0].EndedAt, after[0].EndedAt)
		require.Equal(t, before[0].EndedBy, after[0].EndedBy)
		require.Equal(t, ptr.To(schema.LinkUnlinked), after[0].EndedAs)
		require.Equal(t, []*uuid.UUID{nil, nil}, historyReleaseIDs(t, feature.ID))
	})

	t.Run("AReleaseNoFeatureNames_WritesNothingForAnyFeature", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		feature := newFeature(t, minimal("csv-export"))
		newRelease(t, "v2-4-0", "2.4.0")
		newRelease(t, "v2-5-0", "2.5.0")
		linkRelease(t, "csv-export", "v2-5-0")
		row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		entries := historyRows(t, feature.ID)
		links := releaseLinkRows(t, testDb.DefaultData.OrganizationID)
		mark := markOutbox(t)

		require.Equal(t, http.StatusNoContent, deleteRelease(t, "v2-4-0").StatusCode)

		require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Equal(t, entries, historyRows(t, feature.ID))
		require.Equal(t, links, releaseLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Equal(t, []string{releaseevents.ReleaseDeleted.Name}, eventNamesInOrderSince(t, mark))
	})

	t.Run("ADeployedRelease_IsRefused_AndNothingIsEnded", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		first := newFeature(t, minimal("csv-export"))
		second := newFeature(t, minimal("pdf-export"))
		release := newRelease(t, "v2-4-0", "2.4.0")
		linkRelease(t, "csv-export", "v2-4-0")
		linkRelease(t, "pdf-export", "v2-4-0")
		deployRelease(t, release.ID)
		firstRow := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		secondRow := featureRow(t, testDb.DefaultData.OrganizationID, "pdf-export")
		entries := historyRows(t, first.ID) + historyRows(t, second.ID)
		links := releaseLinkRows(t, testDb.DefaultData.OrganizationID)
		stored := storedRelease(t, "v2-4-0")
		listed := linkedReleases(t, "csv-export", true)
		mark := markOutbox(t)

		requireProblem(t, deleteRelease(t, "v2-4-0"), http.StatusConflict, "DeleteRelease.InUseConflict")

		require.Equal(t, stored, storedRelease(t, "v2-4-0"))
		require.Equal(t, links, releaseLinkRows(t, testDb.DefaultData.OrganizationID), "every entry is as it was, live")
		require.Equal(t, listed, linkedReleases(t, "csv-export", true))
		require.Nil(t, listed[0].EndedAt)
		require.Equal(t, firstRow, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Equal(t, secondRow, featureRow(t, testDb.DefaultData.OrganizationID, "pdf-export"))
		require.Equal(t, entries, historyRows(t, first.ID)+historyRows(t, second.ID), "no entry")
		require.Empty(t, eventNamesInOrderSince(t, mark), "no event of the Features, none of the Release's")
	})

	t.Run("AFormerMember_CannotBeTheAuthorOfTheEnd_AndTheReleaseStays", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		feature := newFeature(t, minimal("csv-export"))
		newRelease(t, "v2-4-0", "2.4.0")
		deployed := newRelease(t, "v2-5-0", "2.5.0")
		linkRelease(t, "csv-export", "v2-4-0")
		linkRelease(t, "csv-export", "v2-5-0")
		deployRelease(t, deployed.ID)
		row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		entries := historyRows(t, feature.ID)
		links := releaseLinkRows(t, testDb.DefaultData.OrganizationID)
		stored := storedRelease(t, "v2-4-0")
		mark := markOutbox(t)
		_, err := organizationdb.New(testServer.Dependencies.DB).DeleteUserOnOrganization(t.Context(), organizationdb.DeleteUserOnOrganizationParams{
			UserID:         testDb.DefaultData.UserID,
			OrganizationID: testDb.DefaultData.OrganizationID,
		})
		require.NoError(t, err)

		requireProblem(t, deleteRelease(t, "no-such-release"), http.StatusNotFound, "DeleteRelease.NotFound")
		requireProblem(t, deleteRelease(t, "v2-4-0"), http.StatusForbidden, "CurrentUser.NotInOrganization")
		// An entry to end is met before the deployment that would refuse the
		// deletion anyway.
		requireProblem(t, deleteRelease(t, "v2-5-0"), http.StatusForbidden, "CurrentUser.NotInOrganization")

		require.Equal(t, stored, storedRelease(t, "v2-4-0"), "the Release was not deleted")
		require.Equal(t, links, releaseLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Equal(t, entries, historyRows(t, feature.ID))
		require.Empty(t, eventNamesInOrderSince(t, mark))
	})

	t.Run("TheOneWhoEndsAnEntry_IsRecorded_NotTheOneWhoNamedTheRelease", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newRelease(t, "v2-4-0", "2.4.0")
		newRelease(t, "v2-5-0", "2.5.0")
		linkRelease(t, "csv-export", "v2-4-0")
		linkRelease(t, "csv-export", "v2-5-0")
		memberID, theirServer := newSecondMember(t)

		require.Equal(t, http.StatusNoContent, callOn(t, theirServer, http.MethodDelete, releaseLinkPath("csv-export", "v2-4-0"), nil).StatusCode)
		withdrawal := latest(t, "csv-export")
		require.Equal(t, http.StatusNoContent, callOn(t, theirServer, http.MethodDelete, "/releases/v2-5-0", nil).StatusCode)
		deletion := latest(t, "csv-export")

		require.Equal(t, schema.LinkUnlinked, withdrawal.Carried.Action)
		require.Equal(t, memberID, withdrawal.By.ID, "who withdrew it")
		require.Equal(t, schema.LinkDeleted, deletion.Carried.Action)
		require.Equal(t, memberID, deletion.By.ID, "who deleted it")
		links := linkedReleases(t, "csv-export", true)
		require.Len(t, links, 2)
		for _, link := range links {
			require.Equal(t, testDb.DefaultData.UserID, link.LinkedBy.ID, "%s: still who named it", link.Release.Slug)
			require.NotNil(t, link.EndedBy, link.Release.Slug)
			require.Equal(t, memberID, link.EndedBy.ID, "%s: who ended it", link.Release.Slug)
		}
	})

	t.Run("AnotherOrganizationsLinksAreNeverTouched", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		neighbour, theirServer := newNeighbourOrganization(t)
		theirFeature := newFeatureOn(t, theirServer, minimal("sso"))
		newReleaseOn(t, theirServer, "shared-slug", "2.4.0")
		newReleaseOn(t, theirServer, "their-release", "2.5.0")
		decodeReleaseLink(t, callOn(t, theirServer, http.MethodPut, releaseLinkPath("sso", "shared-slug"), nil))
		decodeReleaseLink(t, callOn(t, theirServer, http.MethodPut, releaseLinkPath("sso", "their-release"), nil))
		newFeature(t, minimal("csv-export"))
		newRelease(t, "shared-slug", "2.4.0")
		linkRelease(t, "csv-export", "shared-slug")
		theirReleases := func() string {
			return commonfixture.RowSnapshot(t, testServer.Dependencies.DB,
				`SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id), '[]'::jsonb) FROM release r WHERE r.organization_id = $1`, neighbour)
		}
		releases := theirReleases()
		theirRows := releaseLinkRows(t, neighbour)
		theirEntries := historyRows(t, theirFeature.ID)
		theirEvents := commonfixture.ListOutboxEvents(t, testServer.Dependencies.DB, neighbour)

		t.Run("TheSameSlugEndsOnlyOurEntry", func(t *testing.T) {
			require.Equal(t, http.StatusNoContent, deleteRelease(t, "shared-slug").StatusCode)

			require.False(t, releaseExists(t, "shared-slug"), "ours is gone")
			require.Equal(t, ptr.To(schema.LinkDeleted), linkedReleases(t, "csv-export", true)[0].EndedAs)
			require.Equal(t, releases, theirReleases())
			require.Equal(t, theirRows, releaseLinkRows(t, neighbour))
			require.Equal(t, theirEntries, historyRows(t, theirFeature.ID))
			require.ElementsMatch(t, theirEvents, commonfixture.ListOutboxEvents(t, testServer.Dependencies.DB, neighbour))
			theirs := commonfixture.AssertJSONResponse[[]schema.FeatureReleaseLink](t,
				callOn(t, theirServer, http.MethodGet, "/features/sso/releases", nil), http.StatusOK)
			require.Len(t, theirs, 2)
			for _, link := range theirs {
				require.Nil(t, link.EndedAt, "theirs are live")
			}
		})

		t.Run("AReleaseOnlyTheyHave_IsNotFoundForUs", func(t *testing.T) {
			requireProblem(t, deleteRelease(t, "their-release"), http.StatusNotFound, "DeleteRelease.NotFound")
			require.Equal(t, releases, theirReleases())
			require.Equal(t, theirRows, releaseLinkRows(t, neighbour))
		})
	})
}

// announcedCarried is the id of the Feature each FEATURE_CARRIED_CHANGED event
// announced since mark, in the order the events were written.
func announcedCarried(t *testing.T, mark outboxMark) []uuid.UUID {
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
		if mark[id] || eventType != events.FeatureCarriedChanged.Type {
			continue
		}
		ids = append(ids, decode[schema.FeatureChanged](t, data).Feature.ID)
	}
	require.NoError(t, rows.Err())
	return ids
}

// newSecondMember adds another active member to the default organization, and
// returns their id and a server that acts as them.
func newSecondMember(t *testing.T) (uuid.UUID, *tests.TestServer) {
	t.Helper()
	var userID uuid.UUID
	require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
		`INSERT INTO "user" (external_id, name, email) VALUES ('second-member', 'Second Member', 'second.member@example.com') RETURNING id`).Scan(&userID))
	_, err := testServer.Dependencies.DB.Exec(t.Context(),
		`INSERT INTO user_on_organization (organization_id, user_id) VALUES ($1, $2)`, testDb.DefaultData.OrganizationID, userID)
	require.NoError(t, err)

	theirData := *testDb.DefaultData
	theirData.UserID = userID
	theirDatabase := *testDb
	theirDatabase.DefaultData = &theirData
	server := tests.NewTestServer(&theirDatabase)
	t.Cleanup(func() { require.NoError(t, server.Close()) })
	return userID, server
}
