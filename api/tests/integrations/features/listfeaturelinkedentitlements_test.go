package features_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
)

func TestListFeatureLinkedEntitlements(t *testing.T) {
	t.Run("AFeatureWithoutLinks_ListsAnEmptyArray", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))

		for _, query := range []string{"", "?includeEnded=true", "?includeEnded=false"} {
			raw := answer(t, call(t, http.MethodGet, "/features/csv-export/entitlements"+query, nil), http.StatusOK)
			require.JSONEq(t, "[]", string(raw), "an array, never null: %q", query)
		}
	})

	t.Run("TheLiveLinksComeFirstNewestFirst_AndTheEndedOnesOnlyWhenAsked", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		for _, slug := range []string{"ent-a", "ent-b", "ent-c", "ent-d"} {
			newEntitlement(t, slug)
		}
		for _, slug := range []string{"ent-a", "ent-b", "ent-c", "ent-d"} {
			tick()
			linkEntitlement(t, "csv-export", slug)
		}
		unlinkEntitlement(t, "csv-export", "ent-b")
		unlinkEntitlement(t, "csv-export", "ent-d")
		tick()
		// A link made again is the newest live one, and the ended link of the
		// same entitlement stays where it is.
		linkEntitlement(t, "csv-export", "ent-b")

		require.Equal(t, []string{"ent-b", "ent-c", "ent-a"}, entitlementSlugs(linkedEntitlements(t, "csv-export", false)))
		withEnded := linkedEntitlements(t, "csv-export", true)
		require.Equal(t, []string{"ent-b", "ent-c", "ent-a", "ent-d", "ent-b"}, entitlementSlugs(withEnded),
			"the live links, then the ended ones, each newest first")
		for i, link := range withEnded {
			require.Equal(t, i >= 3, link.EndedAt != nil, "link %d", i)
		}
	})

	t.Run("AnUnknownFeature_IsNotFound", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))

		requireProblem(t, call(t, http.MethodGet, "/features/pdf-export/entitlements", nil), http.StatusNotFound, "ListFeatureLinkedEntitlements.NotFound")
		requireProblem(t, call(t, http.MethodGet, "/features/pdf-export/entitlements?includeEnded=true", nil), http.StatusNotFound, "ListFeatureLinkedEntitlements.NotFound")
	})

	t.Run("AnEntitlementDeletedOutsideTheModule_IsNotAnErrorOfTheOthers", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newEntitlement(t, "ent-a")
		newEntitlement(t, "ent-b")
		linkEntitlement(t, "csv-export", "ent-a")
		linkEntitlement(t, "csv-export", "ent-b")
		unlinkEntitlement(t, "csv-export", "ent-b")
		// The entitlement of an ended link is deleted: its copy is all that is
		// left.
		_, err := testServer.Dependencies.DB.Exec(t.Context(),
			`DELETE FROM entitlement WHERE organization_id = $1 AND slug = 'ent-b'`, testDb.DefaultData.OrganizationID)
		require.NoError(t, err)

		links := linkedEntitlements(t, "csv-export", true)

		require.Equal(t, []string{"ent-a", "ent-b"}, entitlementSlugs(links))
		require.Nil(t, links[1].Entitlement.ID, "the entitlement is gone")
		require.Equal(t, "Entitlement ent-b", links[1].Entitlement.Name)
		require.Nil(t, links[1].Entitlement.Type)
		raw := answer(t, call(t, http.MethodGet, "/features/csv-export/entitlements?includeEnded=true", nil), http.StatusOK)
		gone := decode[[]map[string]any](t, raw)[1]["entitlement"].(map[string]any)
		require.Contains(t, gone, "id")
		require.Nil(t, gone["id"], "the id of a deleted entitlement is null")
		entry := history(t, "csv-export")[0]
		require.Equal(t, schema.LinkUnlinked, entry.EntitlementLink.Action)
		require.Nil(t, entry.EntitlementLink.Entitlement.ID, "so is the id its entry names")
		require.Equal(t, "ent-b", entry.EntitlementLink.Entitlement.Slug)
	})
}
