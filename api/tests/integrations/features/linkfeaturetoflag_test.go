package features_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
)

func TestLinkFeatureToFlag(t *testing.T) {
	t.Run("ALink_RecordsTheLinkItsEntryAndItsEventAtOneInstant", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		flagID := newFlag(t, "new-dashboard")
		before := getFeature(t, "csv-export")
		row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		mark := markOutbox(t)
		tick()

		raw := answer(t, putFlagLink(t, "csv-export", "new-dashboard", roleBody(schema.RoleGating)), http.StatusOK)

		link := decode[schema.FeatureFlagLink](t, raw)
		require.Equal(t, schema.FeatureLinkedFlag{ID: &flagID, Slug: "new-dashboard", Name: "Flag new-dashboard", Type: ptr.To("boolean")}, link.Flag)
		require.Equal(t, ptr.To(schema.RoleGating), link.Role)
		require.Equal(t, testDb.DefaultData.UserID, link.LinkedBy.ID)
		require.Equal(t, testDb.DefaultData.Name, link.LinkedBy.Name)
		require.Nil(t, link.EndedAt)
		require.Nil(t, link.EndedBy)
		require.Nil(t, link.EndedAs)
		for _, key := range []string{"endedAt", "endedBy", "endedAs"} {
			require.Contains(t, members(t, raw), key, "a live link publishes %s as null, not absent", key)
			require.Nil(t, members(t, raw)[key])
		}
		require.True(t, link.LinkedAt.After(before.CreatedAt))
		require.Equal(t, []schema.FeatureFlagLink{link}, linkedFlags(t, "csv-export", false))

		entry := latest(t, "csv-export")
		require.Equal(t, schema.KindFlagLink, entry.Kind)
		require.Equal(t, &schema.FeatureFlagLinkMove{
			Action:   schema.LinkLinked,
			Flag:     schema.FeatureHistoryFlag{ID: &flagID, Slug: "new-dashboard", Name: "Flag new-dashboard"},
			Role:     ptr.To(schema.RoleGating),
			FromRole: nil,
		}, entry.FlagLink)
		require.Nil(t, entry.Stage)
		require.Nil(t, entry.Target)
		require.Nil(t, entry.Note)
		require.Equal(t, testDb.DefaultData.UserID, entry.By.ID)
		require.Len(t, history(t, "csv-export"), 2)
		stored := members(t, answer(t, call(t, http.MethodGet, "/features/csv-export/history", nil), http.StatusOK))["items"].([]any)[0].(map[string]any)
		require.Contains(t, stored["flagLink"], "fromRole", "published as null when there is none")
		require.Nil(t, stored["flagLink"].(map[string]any)["fromRole"], "only a ROLE_CHANGED carries the role before")
		require.Contains(t, stored["flagLink"], "role")

		added := featureEventsSince(t, mark)
		requireEvents(t, added, events.FeatureLinkedFlagsChanged)
		changed := decode[schema.FeatureChanged](t, added[0].Data)
		require.Equal(t, entry, changed.Entry)
		require.Equal(t, getFeature(t, "csv-export"), *changed.Feature)
		requireSameInstant(t, link.LinkedAt, entry.OccurredAt, "the link and its entry")
		requireSameInstant(t, entry.OccurredAt, added[0].OccurredAt.Time, "the entry and its event")

		require.Equal(t, before, getFeature(t, "csv-export"), "a link does not touch the Feature")
		require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
	})

	t.Run("WithoutABody_TheLinkHasNoRole", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFlag(t, "new-dashboard")

		raw := answer(t, putFlagLink(t, "csv-export", "new-dashboard", nil), http.StatusOK)

		require.Contains(t, members(t, raw), "role", "no role is published as null, not omitted")
		require.Nil(t, members(t, raw)["role"])
		entry := latest(t, "csv-export")
		require.Equal(t, schema.LinkLinked, entry.FlagLink.Action)
		require.Nil(t, entry.FlagLink.Role)
		items := members(t, answer(t, call(t, http.MethodGet, "/features/csv-export/history", nil), http.StatusOK))["items"].([]any)
		linked := items[0].(map[string]any)["flagLink"].(map[string]any)
		require.Contains(t, linked, "role")
		require.Nil(t, linked["role"])
	})

	t.Run("AnEmptyBody_IsTheSameAsNone", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFlag(t, "new-dashboard")

		link := linkFlag(t, "csv-export", "new-dashboard", nil)
		mark := markOutbox(t)
		again := decodeLink(t, putFlagLink(t, "csv-export", "new-dashboard", map[string]any{}))

		require.Equal(t, link, again)
		requireNoFeatureEventSince(t, mark)
	})

	t.Run("TheSameLinkAgain_AnswersItAndWritesNothing", func(t *testing.T) {
		for name, kept := range map[string]*schema.FeatureFlagRole{"WithARole": role(schema.RoleRollout), "WithoutARole": nil} {
			t.Run(name, func(t *testing.T) {
				t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
				newFeature(t, minimal("csv-export"))
				newFlag(t, "new-dashboard")
				link := linkFlag(t, "csv-export", "new-dashboard", kept)
				rows := flagLinkRows(t, testDb.DefaultData.OrganizationID)
				entries := history(t, "csv-export")
				mark := markOutbox(t)
				tick()

				again := linkFlag(t, "csv-export", "new-dashboard", kept)

				require.Equal(t, link, again, "the link as it is: same id, same date")
				require.Equal(t, rows, flagLinkRows(t, testDb.DefaultData.OrganizationID))
				require.Equal(t, entries, history(t, "csv-export"))
				requireNoFeatureEventSince(t, mark)
			})
		}
	})

	t.Run("AnotherRole_ChangesTheRoleAndRecordsTheOneBefore", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		flagID := newFlag(t, "new-dashboard")
		link := linkFlag(t, "csv-export", "new-dashboard", role(schema.RoleGating))
		mark := markOutbox(t)
		tick()

		changed := linkFlag(t, "csv-export", "new-dashboard", role(schema.RoleRollout))

		require.Equal(t, link.ID, changed.ID, "the same link")
		requireSameInstant(t, link.LinkedAt, changed.LinkedAt, "it was made once")
		require.Equal(t, ptr.To(schema.RoleRollout), changed.Role)
		require.Equal(t, []schema.FeatureFlagLink{changed}, linkedFlags(t, "csv-export", true), "no second link")
		entries := history(t, "csv-export")
		require.Len(t, entries, 3)
		require.Equal(t, &schema.FeatureFlagLinkMove{
			Action:   schema.LinkRoleChanged,
			Flag:     schema.FeatureHistoryFlag{ID: &flagID, Slug: "new-dashboard", Name: "Flag new-dashboard"},
			Role:     ptr.To(schema.RoleRollout),
			FromRole: ptr.To(schema.RoleGating),
		}, entries[0].FlagLink)
		require.Equal(t, schema.LinkLinked, entries[1].FlagLink.Action, "the entry of the link stays as it was")
		require.Equal(t, ptr.To(schema.RoleGating), entries[1].FlagLink.Role)
		require.True(t, entries[0].OccurredAt.After(link.LinkedAt))

		added := featureEventsSince(t, mark)
		requireEvents(t, added, events.FeatureLinkedFlagsChanged)
		require.Equal(t, entries[0], decode[schema.FeatureChanged](t, added[0].Data).Entry)
		requireSameInstant(t, entries[0].OccurredAt, added[0].OccurredAt.Time)
	})

	t.Run("FromARoleToNone_AndFromNoneToARole", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFlag(t, "new-dashboard")
		linkFlag(t, "csv-export", "new-dashboard", role(schema.RoleKillSwitch))
		mark := markOutbox(t)

		removed := linkFlag(t, "csv-export", "new-dashboard", nil)

		require.Nil(t, removed.Role)
		entry := latest(t, "csv-export")
		require.Equal(t, schema.LinkRoleChanged, entry.FlagLink.Action)
		require.Nil(t, entry.FlagLink.Role)
		require.Equal(t, ptr.To(schema.RoleKillSwitch), entry.FlagLink.FromRole)
		requireEvents(t, featureEventsSince(t, mark), events.FeatureLinkedFlagsChanged)

		set := linkFlag(t, "csv-export", "new-dashboard", role(schema.RoleABTest))

		require.Equal(t, ptr.To(schema.RoleABTest), set.Role)
		entry = latest(t, "csv-export")
		require.Equal(t, schema.LinkRoleChanged, entry.FlagLink.Action)
		require.Equal(t, ptr.To(schema.RoleABTest), entry.FlagLink.Role)
		require.Nil(t, entry.FlagLink.FromRole, "it had no role")
		require.Len(t, history(t, "csv-export"), 4)
		require.Len(t, featureEventsSince(t, mark), 2)
	})

	t.Run("EveryRole_IsAccepted", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFlag(t, "new-dashboard")

		for _, r := range []schema.FeatureFlagRole{schema.RoleGating, schema.RoleRollout, schema.RoleABTest, schema.RoleKillSwitch} {
			require.Equal(t, ptr.To(r), linkFlag(t, "csv-export", "new-dashboard", role(r)).Role, r)
		}
	})

	t.Run("AFeatureCanHaveSeveralFlags_AndAFlagServesOne", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFlag(t, "new-dashboard")
		newFlag(t, "export-formats")
		tick()
		linkFlag(t, "csv-export", "new-dashboard", role(schema.RoleGating))
		tick()
		linkFlag(t, "csv-export", "export-formats", role(schema.RoleRollout))

		require.Equal(t, []string{"export-formats", "new-dashboard"}, flagSlugs(linkedFlags(t, "csv-export", false)))
		require.Equal(t, 2, flagLinkEntries(t))
	})

	t.Run("AFlagLinkedToAnotherFeature_IsAConflictNamingIt_AndNothingIsWritten", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFeature(t, minimal("pdf-export"))
		newFlag(t, "new-dashboard")
		held := linkFlag(t, "csv-export", "new-dashboard", role(schema.RoleGating))
		rows := flagLinkRows(t, testDb.DefaultData.OrganizationID)
		row := featureRow(t, testDb.DefaultData.OrganizationID, "pdf-export")
		mark := markOutbox(t)

		for name, body := range map[string]any{"WithARole": roleBody(schema.RoleRollout), "WithoutARole": nil, "WithTheSameRole": roleBody(schema.RoleGating)} {
			t.Run(name, func(t *testing.T) {
				problem := requireProblem(t, putFlagLink(t, "pdf-export", "new-dashboard", body), http.StatusConflict, "LinkFeatureToFlag.FlagLinkedElsewhere")
				require.Contains(t, problem.Detail, "csv-export", "it names the Feature that holds the flag")
				require.Contains(t, problem.Detail, "new-dashboard")
			})
		}

		require.Equal(t, rows, flagLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "pdf-export"))
		require.Len(t, history(t, "pdf-export"), 1)
		require.Len(t, history(t, "csv-export"), 2)
		require.Empty(t, linkedFlags(t, "pdf-export", true))
		require.Equal(t, []schema.FeatureFlagLink{held}, linkedFlags(t, "csv-export", false))
		requireNoFeatureEventSince(t, mark)
	})

	t.Run("AnUnknownFeature_IsNotFound", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFlag(t, "new-dashboard")
		mark := markOutbox(t)

		requireProblem(t, putFlagLink(t, "pdf-export", "new-dashboard", roleBody(schema.RoleGating)), http.StatusNotFound, "LinkFeatureToFlag.NotFound")
		requireProblem(t, putFlagLink(t, "pdf-export", "missing-flag", nil), http.StatusNotFound, "LinkFeatureToFlag.NotFound")

		require.Equal(t, "[]", flagLinkRows(t, testDb.DefaultData.OrganizationID))
		requireNoFeatureEventSince(t, mark)
	})

	t.Run("AnUnknownFeatureAndFlag_AnswersTheFeatureNotFound", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		mark := markOutbox(t)

		requireProblem(t, putFlagLink(t, "pdf-export", "missing-flag", roleBody(schema.RoleGating)), http.StatusNotFound, "LinkFeatureToFlag.NotFound")

		require.Equal(t, "[]", flagLinkRows(t, testDb.DefaultData.OrganizationID))
		requireNoFeatureEventSince(t, mark)
	})

	t.Run("AnUnknownFlag_IsNotFound_AndNothingIsWritten", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFlag(t, "new-dashboard")
		row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
		mark := markOutbox(t)

		requireProblem(t, putFlagLink(t, "csv-export", "missing-flag", roleBody(schema.RoleGating)), http.StatusNotFound, "LinkFeatureToFlag.FlagNotFound")

		require.Equal(t, "[]", flagLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
		require.Len(t, history(t, "csv-export"), 1)
		requireNoFeatureEventSince(t, mark)
	})

	t.Run("AnInvalidRole_IsRefused_AndNothingIsWritten", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFlag(t, "new-dashboard")
		linkFlag(t, "csv-export", "new-dashboard", role(schema.RoleGating))
		rows := flagLinkRows(t, testDb.DefaultData.OrganizationID)
		mark := markOutbox(t)

		for name, body := range map[string]any{
			"AnUnknownRole": map[string]any{"role": "OBSERVER"},
			"InLowerCase":   map[string]any{"role": "gating"},
			"Empty":         map[string]any{"role": ""},
		} {
			t.Run(name, func(t *testing.T) {
				requireProblem(t, putFlagLink(t, "csv-export", "new-dashboard", body), http.StatusUnprocessableEntity, "LinkFeatureToFlag.InvalidRole")
				// A flag that is not there is the same refusal: the body is
				// checked before anything is looked up.
				requireProblem(t, putFlagLink(t, "csv-export", "missing-flag", body), http.StatusUnprocessableEntity, "LinkFeatureToFlag.InvalidRole")
			})
		}

		require.Equal(t, rows, flagLinkRows(t, testDb.DefaultData.OrganizationID))
		require.Len(t, history(t, "csv-export"), 2)
		requireNoFeatureEventSince(t, mark)
	})

	t.Run("ARenamedFlag_StaysLinked_AndTheEntryKeepsTheNamesItWasMadeWith", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		flagID := newFlag(t, "new-dashboard")
		made := linkFlag(t, "csv-export", "new-dashboard", role(schema.RoleGating))

		renameFlag(t, "new-dashboard", "dashboard-2", "Dashboard 2")

		links := linkedFlags(t, "csv-export", false)
		require.Len(t, links, 1)
		require.Equal(t, made.ID, links[0].ID)
		require.Equal(t, schema.FeatureLinkedFlag{ID: &flagID, Slug: "dashboard-2", Name: "Dashboard 2", Type: ptr.To("boolean")}, links[0].Flag,
			"a live link reads its flag's slug, name and type")
		require.Equal(t, schema.FeatureHistoryFlag{ID: &flagID, Slug: "new-dashboard", Name: "Flag new-dashboard"}, latest(t, "csv-export").FlagLink.Flag,
			"the entry says what the flag was called then")

		// The flag is now addressed by its new slug, and the old one is no flag.
		mark := markOutbox(t)
		require.Equal(t, links[0], linkFlag(t, "csv-export", "dashboard-2", role(schema.RoleGating)))
		requireNoFeatureEventSince(t, mark)
		requireProblem(t, putFlagLink(t, "csv-export", "new-dashboard", nil), http.StatusNotFound, "LinkFeatureToFlag.FlagNotFound")

		linkFlag(t, "csv-export", "dashboard-2", role(schema.RoleRollout))
		require.Equal(t, schema.FeatureHistoryFlag{ID: &flagID, Slug: "dashboard-2", Name: "Dashboard 2"}, latest(t, "csv-export").FlagLink.Flag,
			"a later fact names the flag as it is called then")
	})

	t.Run("AnArchivedFeatureCanStillChangeItsLinks", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFlag(t, "new-dashboard")
		moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Archived})

		linkFlag(t, "csv-export", "new-dashboard", role(schema.RoleKillSwitch))
		unlinkFlag(t, "csv-export", "new-dashboard")

		require.Equal(t, schema.Archived, getFeature(t, "csv-export").Stage)
	})

	t.Run("ALinkNeverMakesAFeatureUndeletable", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		created := newFeature(t, minimal("csv-export"))
		newFlag(t, "new-dashboard")
		linkFlag(t, "csv-export", "new-dashboard", role(schema.RoleGating))
		require.True(t, getFeature(t, "csv-export").Deletable)

		require.Equal(t, http.StatusNoContent, call(t, http.MethodDelete, "/features/csv-export", nil).StatusCode)

		require.Zero(t, historyRows(t, created.ID), "its history went with it")
		require.Equal(t, "[]", flagLinkRows(t, testDb.DefaultData.OrganizationID), "and so did its links")
	})
}
