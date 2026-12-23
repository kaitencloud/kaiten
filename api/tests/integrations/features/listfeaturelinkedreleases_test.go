package features_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
)

func TestListFeatureLinkedReleases(t *testing.T) {
	t.Run("AFeatureWithoutReleases_ListsAnEmptyArray", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))

		for _, query := range []string{"", "?includeEnded=true", "?includeEnded=false"} {
			raw := answer(t, call(t, http.MethodGet, "/features/csv-export/releases"+query, nil), http.StatusOK)
			require.JSONEq(t, "[]", string(raw), "an array, never null: %q", query)
		}
	})

	t.Run("TheLiveEntriesComeFirst_AndEachGroupByWhenTheReleaseWasNamed", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		for slug, version := range map[string]string{"rel-a": "1.0.0", "rel-b": "2.0.0", "rel-c": "3.0.0", "rel-d": "4.0.0"} {
			newRelease(t, slug, version)
		}
		for _, slug := range []string{"rel-a", "rel-b", "rel-c", "rel-d"} {
			tick()
			linkRelease(t, "csv-export", slug)
		}
		// Named b then d, withdrawn d then b: by the date they ended b would
		// come first among the ended ones, by the date they were named d does.
		// Both were named after a, which stays live: by the date they were named
		// alone, d would come before it.
		tick()
		unlinkRelease(t, "csv-export", "rel-d")
		tick()
		unlinkRelease(t, "csv-export", "rel-b")

		require.Equal(t, []string{"rel-c", "rel-a"}, releaseSlugs(linkedReleases(t, "csv-export", false)))
		require.Equal(t, []string{"rel-c", "rel-a", "rel-d", "rel-b"}, releaseSlugs(linkedReleases(t, "csv-export", true)),
			"the live entries, then the ended ones, each newest named first")

		tick()
		linkRelease(t, "csv-export", "rel-b")

		require.Equal(t, []string{"rel-b", "rel-c", "rel-a"}, releaseSlugs(linkedReleases(t, "csv-export", false)))
		withEnded := linkedReleases(t, "csv-export", true)
		require.Equal(t, []string{"rel-b", "rel-c", "rel-a", "rel-d", "rel-b"}, releaseSlugs(withEnded),
			"a Release named again is listed twice, its ended entry where it was")
		for i, link := range withEnded {
			require.Equal(t, i >= 3, link.EndedAt != nil, "link %d", i)
		}
	})

	t.Run("AReleaseOnlyAChangeOfStageNames_IsNotListed", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newRelease(t, "v2-4-0", "2.4.0")
		moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.GA, ReleaseSlug: ptr.To("v2-4-0")})

		require.Empty(t, linkedReleases(t, "csv-export", true))
		require.Zero(t, carriedEntries(t))
	})

	t.Run("AnEndedEntryOfAReleaseDeletedSince_KeepsItsCopy", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newRelease(t, "v2-4-0", "2.4.0")
		linkRelease(t, "csv-export", "v2-4-0")
		unlinkRelease(t, "csv-export", "v2-4-0")
		require.Equal(t, http.StatusNoContent, call(t, http.MethodDelete, "/releases/v2-4-0", nil).StatusCode)

		links := linkedReleases(t, "csv-export", true)

		require.Len(t, links, 1)
		require.Equal(t, schema.FeatureRelease{ID: nil, Slug: "v2-4-0", Version: "2.4.0"}, links[0].Release)
		require.Equal(t, ptr.To(schema.LinkUnlinked), links[0].EndedAs, "it ended by the withdrawal")
		raw := answer(t, call(t, http.MethodGet, "/features/csv-export/releases?includeEnded=true", nil), http.StatusOK)
		gone := decode[[]map[string]any](t, raw)[0]["release"].(map[string]any)
		require.Contains(t, gone, "id")
		require.Nil(t, gone["id"], "the id of a deleted Release is null")
		for _, entry := range history(t, "csv-export")[:2] {
			require.Equal(t, &schema.FeatureRelease{ID: nil, Slug: "v2-4-0", Version: "2.4.0"}, entry.Carried.Release)
		}
	})

	t.Run("AnUnknownFeature_IsNotFound", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))

		requireProblem(t, call(t, http.MethodGet, "/features/pdf-export/releases", nil), http.StatusNotFound, "ListFeatureLinkedReleases.NotFound")
		requireProblem(t, call(t, http.MethodGet, "/features/pdf-export/releases?includeEnded=true", nil), http.StatusNotFound, "ListFeatureLinkedReleases.NotFound")
	})
}
