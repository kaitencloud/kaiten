package features_test

import (
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	featureflagevents "github.com/kaitencloud/kaiten/api/internal/modules/featureflags/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	organizationdb "github.com/kaitencloud/kaiten/api/internal/modules/organization/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

// TestDeletingALinkedFlag: a Feature never keeps a flag from being deleted. The
// deletion ends the Feature's link in its own transaction, and what the
// Feature's history and the outbox say of it is written there too.
func TestDeletingALinkedFlag(t *testing.T) {
	t.Run("EndsTheLink_RecordsIt_AndAnnouncesItBeforeTheFlagsOwnEvent", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		feature := newFeature(t, minimal("csv-export"))
		flagID := newFlag(t, "new-dashboard")
		made := linkFlag(t, "csv-export", "new-dashboard", role(schema.RoleRollout))
		renameFlag(t, "new-dashboard", "dashboard-2", "Dashboard 2")
		mark := markOutbox(t)
		tick()

		require.Equal(t, http.StatusNoContent, deleteFlag(t, "dashboard-2").StatusCode)

		require.False(t, flagExists(t, "dashboard-2"))
		require.Empty(t, linkedFlags(t, "csv-export", false), "a live list leaves it out")
		ended := linkedFlags(t, "csv-export", true)
		require.Len(t, ended, 1)
		link := ended[0]
		require.Equal(t, made.ID, link.ID, "the same link, ended: not a new one")
		require.Equal(t, schema.FeatureLinkedFlag{ID: nil, Slug: "dashboard-2", Name: "Dashboard 2", Type: nil}, link.Flag,
			"the copy it kept at the instant it ended, no flag any more and no type")
		require.Equal(t, ptr.To(schema.RoleRollout), link.Role)
		requireSameInstant(t, made.LinkedAt, link.LinkedAt)
		require.NotNil(t, link.EndedAt)
		require.NotNil(t, link.EndedBy)
		require.Equal(t, testDb.DefaultData.UserID, link.EndedBy.ID)
		require.Equal(t, testDb.DefaultData.Name, link.EndedBy.Name)
		require.Equal(t, ptr.To(schema.LinkDeleted), link.EndedAs)

		entry := latest(t, "csv-export")
		require.Equal(t, schema.KindFlagLink, entry.Kind)
		require.Equal(t, &schema.FeatureFlagLinkMove{
			Action:   schema.LinkDeleted,
			Flag:     schema.FeatureHistoryFlag{ID: nil, Slug: "dashboard-2", Name: "Dashboard 2"},
			Role:     ptr.To(schema.RoleRollout),
			FromRole: nil,
		}, entry.FlagLink, "the names of the instant and the role the link had, with no id now the flag is gone")
		require.Equal(t, []*uuid.UUID{nil, nil}, historyFlagIDs(t, feature.ID), "the earlier entry loses its id too")
		require.Len(t, history(t, "csv-export"), 3, "its creation, the link and its end")

		require.Equal(t, []string{events.FeatureLinkedFlagsChanged.Name, featureflagevents.FeatureFlagDeleted.Name}, eventNamesInOrderSince(t, mark),
			"the Feature's event first, then the flag's own")
		added := featureModuleEventsSince(t, mark)
		requireEvents(t, added, events.FeatureLinkedFlagsChanged)
		changed := decode[schema.FeatureChanged](t, added[0].Data)
		require.Equal(t, entry.ID, changed.Entry.ID)
		require.Equal(t, schema.LinkDeleted, changed.Entry.FlagLink.Action)
		require.Equal(t, ptr.To(flagID), changed.Entry.FlagLink.Flag.ID, "the flag still existed when it was announced")
		require.Equal(t, getFeature(t, "csv-export"), *changed.Feature)
		requireSameInstant(t, *link.EndedAt, entry.OccurredAt, "the end and its entry")
		requireSameInstant(t, entry.OccurredAt, added[0].OccurredAt.Time, "the entry and its event")
		require.True(t, link.EndedAt.After(link.LinkedAt))
	})

	t.Run("ALinkWithoutARole_IsDeletedWithoutOne", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFlag(t, "new-dashboard")
		linkFlag(t, "csv-export", "new-dashboard", nil)

		require.Equal(t, http.StatusNoContent, deleteFlag(t, "new-dashboard").StatusCode)

		require.Nil(t, latest(t, "csv-export").FlagLink.Role)
		require.Nil(t, linkedFlags(t, "csv-export", true)[0].Role)
	})

	t.Run("AFlagWhoseLinkWasUnlinked_WritesNothingForTheFeature", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		feature := newFeature(t, minimal("csv-export"))
		newFlag(t, "new-dashboard")
		linkFlag(t, "csv-export", "new-dashboard", role(schema.RoleGating))
		unlinkFlag(t, "csv-export", "new-dashboard")
		featureBefore := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		entries := historyRows(t, feature.ID)
		before := linkedFlags(t, "csv-export", true)
		mark := markOutbox(t)

		require.Equal(t, http.StatusNoContent, deleteFlag(t, "new-dashboard").StatusCode)

		require.Equal(t, featureBefore, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Equal(t, entries, historyRows(t, feature.ID), "no entry for a link that had ended")
		require.Empty(t, featureModuleEventsSince(t, mark))
		require.Equal(t, []string{featureflagevents.FeatureFlagDeleted.Name}, eventNamesInOrderSince(t, mark))
		after := linkedFlags(t, "csv-export", true)
		require.Len(t, after, 1)
		require.Equal(t, before[0].Flag.Slug, after[0].Flag.Slug, "the ended link keeps its copy")
		require.Equal(t, before[0].Flag.Name, after[0].Flag.Name)
		require.Nil(t, after[0].Flag.ID, "and loses the flag's id")
		require.Equal(t, before[0].EndedAt, after[0].EndedAt)
		require.Equal(t, ptr.To(schema.LinkUnlinked), after[0].EndedAs, "still ended by the unlink")
	})

	t.Run("AFlagNoFeatureIsLinkedTo_WritesNothingForAnyFeature", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		feature := newFeature(t, minimal("csv-export"))
		newFlag(t, "new-dashboard")
		newFlag(t, "other-flag")
		linkFlag(t, "csv-export", "other-flag", nil)
		featureBefore := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		entries := historyRows(t, feature.ID)
		links := flagLinkRows(t, testDb.DefaultData.OrganizationID)
		mark := markOutbox(t)

		require.Equal(t, http.StatusNoContent, deleteFlag(t, "new-dashboard").StatusCode)

		require.False(t, flagExists(t, "new-dashboard"))
		require.Equal(t, featureBefore, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Equal(t, entries, historyRows(t, feature.ID))
		require.Equal(t, links, flagLinkRows(t, testDb.DefaultData.OrganizationID), "another flag's link is left as it is")
		require.Empty(t, featureModuleEventsSince(t, mark))
		require.Equal(t, []string{featureflagevents.FeatureFlagDeleted.Name}, eventNamesInOrderSince(t, mark))
	})

	t.Run("AFlagAVoucherGrants_IsRefused_AndItsLinkStaysLive", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		feature := newFeature(t, minimal("csv-export"))
		flagID := newFlag(t, "new-dashboard")
		linkFlag(t, "csv-export", "new-dashboard", role(schema.RoleKillSwitch))
		grantFlagByVoucher(t, flagID)
		featureBefore := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		entries := historyRows(t, feature.ID)
		links := flagLinkRows(t, testDb.DefaultData.OrganizationID)
		flagBefore := storedFlag(t, "new-dashboard")
		listed := linkedFlags(t, "csv-export", true)
		mark := markOutbox(t)

		requireProblem(t, deleteFlag(t, "new-dashboard"), http.StatusConflict, "DeleteFeatureFlag.InUseConflict")

		require.Equal(t, flagBefore, storedFlag(t, "new-dashboard"))
		require.Equal(t, links, flagLinkRows(t, testDb.DefaultData.OrganizationID), "the link is as it was, live")
		require.Equal(t, listed, linkedFlags(t, "csv-export", true))
		require.Nil(t, listed[0].EndedAt)
		require.Equal(t, featureBefore, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Equal(t, entries, historyRows(t, feature.ID), "no entry")
		require.Empty(t, featureModuleEventsSince(t, mark))
		require.Empty(t, eventNamesInOrderSince(t, mark), "and no event of the flag's either")
	})

	t.Run("AnUnknownFlag_IsNotFound_AndNothingIsWritten", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFlag(t, "new-dashboard")
		linkFlag(t, "csv-export", "new-dashboard", nil)
		links := flagLinkRows(t, testDb.DefaultData.OrganizationID)
		mark := markOutbox(t)

		requireProblem(t, deleteFlag(t, "no-such-flag"), http.StatusNotFound, "DeleteFeatureFlag.NotFound")

		require.Equal(t, links, flagLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Empty(t, eventNamesInOrderSince(t, mark))
	})

	t.Run("AFormerMember_CannotBeTheAuthorOfTheEnd_AndTheFlagStays", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		feature := newFeature(t, minimal("csv-export"))
		newFlag(t, "new-dashboard")
		linkFlag(t, "csv-export", "new-dashboard", role(schema.RoleGating))
		featureBefore := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		entries := historyRows(t, feature.ID)
		links := flagLinkRows(t, testDb.DefaultData.OrganizationID)
		flagBefore := storedFlag(t, "new-dashboard")
		mark := markOutbox(t)
		_, err := organizationdb.New(testServer.Dependencies.DB).DeleteUserOnOrganization(t.Context(), organizationdb.DeleteUserOnOrganizationParams{
			UserID:         testDb.DefaultData.UserID,
			OrganizationID: testDb.DefaultData.OrganizationID,
		})
		require.NoError(t, err)

		requireProblem(t, deleteFlag(t, "new-dashboard"), http.StatusForbidden, "CurrentUser.NotInOrganization")

		require.Equal(t, flagBefore, storedFlag(t, "new-dashboard"), "the flag was not deleted")
		require.Equal(t, links, flagLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Equal(t, featureBefore, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Equal(t, entries, historyRows(t, feature.ID))
		require.Empty(t, eventNamesInOrderSince(t, mark))
	})

	t.Run("AnotherOrganizationsLinksAreNeverTouched", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		neighbour, theirServer := newNeighbourOrganization(t)
		theirFeature := newFeatureOn(t, theirServer, minimal("sso"))
		newFlagOn(t, neighbour, "shared-slug")
		newFlagOn(t, neighbour, "their-flag")
		callOn(t, theirServer, http.MethodPut, flagLinkPath("sso", "shared-slug"), roleBody(schema.RoleRollout))
		callOn(t, theirServer, http.MethodPut, flagLinkPath("sso", "their-flag"), nil)
		newFeature(t, minimal("csv-export"))
		newFlag(t, "shared-slug")
		linkFlag(t, "csv-export", "shared-slug", role(schema.RoleGating))
		theirRows := flagLinkRows(t, neighbour)
		theirEntries := historyRows(t, theirFeature.ID)

		t.Run("TheSameSlugEndsOnlyOurLink", func(t *testing.T) {
			require.Equal(t, http.StatusNoContent, deleteFlag(t, "shared-slug").StatusCode)

			require.Equal(t, theirRows, flagLinkRows(t, neighbour))
			require.Equal(t, theirEntries, historyRows(t, theirFeature.ID))
			require.Equal(t, ptr.To(schema.LinkDeleted), linkedFlags(t, "csv-export", true)[0].EndedAs)
			theirs := commonfixture.AssertJSONResponse[[]schema.FeatureFlagLink](t,
				callOn(t, theirServer, http.MethodGet, "/features/sso/feature-flags", nil), http.StatusOK)
			require.Len(t, theirs, 2)
			for _, link := range theirs {
				require.Nil(t, link.EndedAt, "theirs are live")
			}
		})

		t.Run("AFlagOnlyTheyHave_IsNotFoundForUs", func(t *testing.T) {
			requireProblem(t, deleteFlag(t, "their-flag"), http.StatusNotFound, "DeleteFeatureFlag.NotFound")
			require.Equal(t, theirRows, flagLinkRows(t, neighbour))
		})
	})
}
