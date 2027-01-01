package features_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
)

func TestUnlinkFeatureFromFlag(t *testing.T) {
	t.Run("AnUnlink_EndsTheLinkKeepsTheCopyAndRecordsIt", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		flagID := newFlag(t, "new-dashboard")
		made := linkFlag(t, "csv-export", "new-dashboard", role(schema.RoleKillSwitch))
		renameFlag(t, "new-dashboard", "dashboard-2", "Dashboard 2")
		flagRow := storedFlag(t, "dashboard-2")
		mark := markOutbox(t)
		tick()

		response := call(t, http.MethodDelete, flagLinkPath("csv-export", "dashboard-2"), nil)
		require.Equal(t, http.StatusNoContent, response.StatusCode)

		require.Empty(t, linkedFlags(t, "csv-export", false), "a live list leaves it out")
		raw := answer(t, call(t, http.MethodGet, "/features/csv-export/feature-flags?includeEnded=true", nil), http.StatusOK)
		ended := decode[[]schema.FeatureFlagLink](t, raw)
		require.Len(t, ended, 1)
		link := ended[0]
		require.Equal(t, made.ID, link.ID)
		require.Equal(t, schema.FeatureLinkedFlag{ID: &flagID, Slug: "dashboard-2", Name: "Dashboard 2", Type: nil}, link.Flag,
			"the copy it kept at the instant it ended, and no type")
		require.Equal(t, ptr.To(schema.RoleKillSwitch), link.Role)
		requireSameInstant(t, made.LinkedAt, link.LinkedAt)
		require.NotNil(t, link.EndedAt)
		require.NotNil(t, link.EndedBy)
		require.Equal(t, testDb.DefaultData.UserID, link.EndedBy.ID)
		require.Equal(t, testDb.DefaultData.Name, link.EndedBy.Name)
		require.Equal(t, ptr.To(schema.LinkUnlinked), link.EndedAs)
		published := decode[[]map[string]any](t, raw)[0]["flag"].(map[string]any)
		require.Contains(t, published, "type", "an ended link publishes the type as null, not absent")
		require.Nil(t, published["type"])

		entry := latest(t, "csv-export")
		require.Equal(t, schema.KindFlagLink, entry.Kind)
		require.Equal(t, &schema.FeatureFlagLinkMove{
			Action:   schema.LinkUnlinked,
			Flag:     schema.FeatureHistoryFlag{ID: &flagID, Slug: "dashboard-2", Name: "Dashboard 2"},
			Role:     ptr.To(schema.RoleKillSwitch),
			FromRole: nil,
		}, entry.FlagLink, "the role the link had")
		require.Len(t, history(t, "csv-export"), 3)
		added := featureEventsSince(t, mark)
		requireEvents(t, added, events.FeatureLinkedFlagsChanged)
		changed := decode[schema.FeatureChanged](t, added[0].Data)
		require.Equal(t, entry, changed.Entry)
		require.Equal(t, getFeature(t, "csv-export"), *changed.Feature)
		requireSameInstant(t, *link.EndedAt, entry.OccurredAt, "the end and its entry")
		requireSameInstant(t, entry.OccurredAt, added[0].OccurredAt.Time, "the entry and its event")
		require.True(t, link.EndedAt.After(link.LinkedAt))
		require.Equal(t, flagRow, storedFlag(t, "dashboard-2"), "the flag is left as it is")
	})

	t.Run("ALinkWithoutARole_IsUnlinkedWithoutOne", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFlag(t, "new-dashboard")
		linkFlag(t, "csv-export", "new-dashboard", nil)

		unlinkFlag(t, "csv-export", "new-dashboard")

		require.Nil(t, latest(t, "csv-export").FlagLink.Role)
		require.Nil(t, linkedFlags(t, "csv-export", true)[0].Role)
	})

	t.Run("ALinkAgainAfterAnUnlink_IsANewLink_AndTheEndedOneIsKept", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFlag(t, "new-dashboard")
		first := linkFlag(t, "csv-export", "new-dashboard", role(schema.RoleGating))
		unlinkFlag(t, "csv-export", "new-dashboard")
		mark := markOutbox(t)
		tick()

		second := linkFlag(t, "csv-export", "new-dashboard", role(schema.RoleRollout))

		require.NotEqual(t, first.ID, second.ID)
		require.Nil(t, second.EndedAt)
		requireEvents(t, featureEventsSince(t, mark), events.FeatureLinkedFlagsChanged)
		require.Equal(t, schema.LinkLinked, latest(t, "csv-export").FlagLink.Action)
		require.Equal(t, []schema.FeatureFlagLink{second}, linkedFlags(t, "csv-export", false))
		both := linkedFlags(t, "csv-export", true)
		require.Len(t, both, 2)
		require.Equal(t, second.ID, both[0].ID, "the live link first")
		require.Equal(t, first.ID, both[1].ID)
		require.NotNil(t, both[1].EndedAt, "the ended one is kept")
		require.Len(t, history(t, "csv-export"), 4)
	})

	t.Run("AFlagUnlinked_CanBeLinkedToAnotherFeature", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFeature(t, minimal("pdf-export"))
		newFlag(t, "new-dashboard")
		linkFlag(t, "csv-export", "new-dashboard", nil)
		unlinkFlag(t, "csv-export", "new-dashboard")

		linkFlag(t, "pdf-export", "new-dashboard", nil)

		require.Equal(t, []string{"new-dashboard"}, flagSlugs(linkedFlags(t, "pdf-export", false)))
		require.Empty(t, linkedFlags(t, "csv-export", false))
		require.Len(t, linkedFlags(t, "csv-export", true), 1)
	})

	t.Run("APairThatIsNotLinked_IsNotLinked_AndNothingIsWritten", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFeature(t, minimal("pdf-export"))
		newFlag(t, "new-dashboard")
		newFlag(t, "export-formats")
		newFlag(t, "never-linked")
		linkFlag(t, "pdf-export", "new-dashboard", role(schema.RoleGating))
		linkFlag(t, "csv-export", "export-formats", nil)
		unlinkFlag(t, "csv-export", "export-formats")
		rows := flagLinkRows(t, testDb.DefaultData.OrganizationID)
		mark := markOutbox(t)

		for name, c := range map[string]struct{ feature, flag string }{
			"AFlagNeverLinked":            {"csv-export", "never-linked"},
			"AFlagLinkedToAnotherFeature": {"csv-export", "new-dashboard"},
			"AFlagThatWasUnlinkedFromIt":  {"csv-export", "export-formats"},
			"AFlagNeverLinkedToThisOne":   {"pdf-export", "never-linked"},
		} {
			t.Run(name, func(t *testing.T) {
				requireProblem(t, call(t, http.MethodDelete, flagLinkPath(c.feature, c.flag), nil), http.StatusNotFound, "UnlinkFeatureFromFlag.NotLinked")
			})
		}

		require.Equal(t, rows, flagLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Len(t, history(t, "csv-export"), 3)
		require.Len(t, history(t, "pdf-export"), 2)
		requireNoFeatureEventSince(t, mark)
	})

	t.Run("AnUnknownFeatureOrFlag_IsNotFound", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFlag(t, "new-dashboard")
		linkFlag(t, "csv-export", "new-dashboard", nil)
		rows := flagLinkRows(t, testDb.DefaultData.OrganizationID)
		mark := markOutbox(t)

		requireProblem(t, call(t, http.MethodDelete, flagLinkPath("pdf-export", "new-dashboard"), nil), http.StatusNotFound, "UnlinkFeatureFromFlag.NotFound")
		requireProblem(t, call(t, http.MethodDelete, flagLinkPath("pdf-export", "missing-flag"), nil), http.StatusNotFound, "UnlinkFeatureFromFlag.NotFound")
		requireProblem(t, call(t, http.MethodDelete, flagLinkPath("csv-export", "missing-flag"), nil), http.StatusNotFound, "UnlinkFeatureFromFlag.FlagNotFound")

		require.Equal(t, rows, flagLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Len(t, history(t, "csv-export"), 2)
		requireNoFeatureEventSince(t, mark)
	})
}
