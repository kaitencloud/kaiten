package features_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
)

func TestListFeatureLinkedFlags(t *testing.T) {
	t.Run("AFeatureWithoutLinks_ListsAnEmptyArray", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))

		for _, query := range []string{"", "?includeEnded=true", "?includeEnded=false"} {
			raw := answer(t, call(t, http.MethodGet, "/features/csv-export/feature-flags"+query, nil), http.StatusOK)
			require.JSONEq(t, "[]", string(raw), "an array, never null: %q", query)
		}
	})

	t.Run("TheLiveLinksComeFirstNewestFirst_AndTheEndedOnesOnlyWhenAsked", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		for _, slug := range []string{"flag-a", "flag-b", "flag-c", "flag-d"} {
			newFlag(t, slug)
		}
		for _, slug := range []string{"flag-a", "flag-b", "flag-c", "flag-d"} {
			tick()
			linkFlag(t, "csv-export", slug, nil)
		}
		unlinkFlag(t, "csv-export", "flag-b")
		unlinkFlag(t, "csv-export", "flag-d")
		tick()
		// A link made again is the newest live one, and the ended link of the
		// same flag stays where it is.
		linkFlag(t, "csv-export", "flag-b", role(schema.RoleGating))

		require.Equal(t, []string{"flag-b", "flag-c", "flag-a"}, flagSlugs(linkedFlags(t, "csv-export", false)))
		withEnded := linkedFlags(t, "csv-export", true)
		require.Equal(t, []string{"flag-b", "flag-c", "flag-a", "flag-d", "flag-b"}, flagSlugs(withEnded),
			"the live links, then the ended ones, each newest first")
		for i, link := range withEnded {
			require.Equal(t, i >= 3, link.EndedAt != nil, "link %d", i)
		}
		require.Equal(t, ptr.To(schema.RoleGating), withEnded[0].Role)
		require.Nil(t, withEnded[4].Role, "the ended link of that flag had no role")
	})

	t.Run("AnUnknownFeature_IsNotFound", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))

		requireProblem(t, call(t, http.MethodGet, "/features/pdf-export/feature-flags", nil), http.StatusNotFound, "ListFeatureLinkedFlags.NotFound")
		requireProblem(t, call(t, http.MethodGet, "/features/pdf-export/feature-flags?includeEnded=true", nil), http.StatusNotFound, "ListFeatureLinkedFlags.NotFound")
	})

	t.Run("AFlagDeletedOutsideTheModule_IsNotAnErrorOfTheOthers", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFlag(t, "flag-a")
		newFlag(t, "flag-b")
		linkFlag(t, "csv-export", "flag-a", nil)
		linkFlag(t, "csv-export", "flag-b", nil)
		unlinkFlag(t, "csv-export", "flag-b")
		// The flag of an ended link is deleted: its copy is all that is left.
		_, err := testServer.Dependencies.DB.Exec(t.Context(),
			`DELETE FROM feature_flags WHERE organization_id = $1 AND slug = 'flag-b'`, testDb.DefaultData.OrganizationID)
		require.NoError(t, err)

		links := linkedFlags(t, "csv-export", true)

		require.Equal(t, []string{"flag-a", "flag-b"}, flagSlugs(links))
		require.Nil(t, links[1].Flag.ID, "the flag is gone")
		require.Equal(t, "Flag flag-b", links[1].Flag.Name)
		require.Nil(t, links[1].Flag.Type)
		raw := answer(t, call(t, http.MethodGet, "/features/csv-export/feature-flags?includeEnded=true", nil), http.StatusOK)
		gone := decode[[]map[string]any](t, raw)[1]["flag"].(map[string]any)
		require.Contains(t, gone, "id")
		require.Nil(t, gone["id"], "the id of a deleted flag is null")
		entry := history(t, "csv-export")[0]
		require.Equal(t, schema.LinkUnlinked, entry.FlagLink.Action)
		require.Nil(t, entry.FlagLink.Flag.ID, "so is the id its entry names")
		require.Equal(t, "flag-b", entry.FlagLink.Flag.Slug)
	})
}
