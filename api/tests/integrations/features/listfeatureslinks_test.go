package features_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/pagination"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

// declareLinkedCatalogue is declareCatalogue with links, newest Feature first:
//
//	webhooks     PLANNED    (none)                     entitlement seats
//	audit-log    PLANNED    (none)                     entitlement seats
//	sso          ARCHIVED   security
//	dashboards   GA         reporting                  entitlement seats
//	pdf-export   BETA       export, reporting          flag export-formats, entitlements storage
//	csv-export   PLANNED    export, reporting          flag new-dashboard, entitlements seats, storage
func declareLinkedCatalogue(t *testing.T) {
	t.Helper()
	declareCatalogue(t)
	newFlag(t, "new-dashboard")
	newFlag(t, "export-formats")
	newFlag(t, "unused-flag")
	newEntitlement(t, "seats")
	newEntitlement(t, "storage")
	newEntitlement(t, "unused-entitlement")

	linkFlag(t, "csv-export", "new-dashboard", nil)
	linkFlag(t, "pdf-export", "export-formats", nil)
	for feature, entitlements := range map[string][]string{
		"csv-export": {"seats", "storage"},
		"pdf-export": {"storage"},
		"dashboards": {"seats"},
		"audit-log":  {"seats"},
		"webhooks":   {"seats"},
	} {
		for _, entitlement := range entitlements {
			linkEntitlement(t, feature, entitlement)
		}
	}
}

func TestListFeaturesByLink(t *testing.T) {
	t.Run("EachFilterAlone", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		declareLinkedCatalogue(t)

		for query, want := range map[string][]string{
			"?flag=new-dashboard":             {"csv-export"},
			"?flag=export-formats":            {"pdf-export"},
			"?entitlement=seats":              {"webhooks", "audit-log", "dashboards", "csv-export"},
			"?entitlement=storage":            {"pdf-export", "csv-export"},
			"?flag=unused-flag":               {},
			"?entitlement=unused-entitlement": {},
		} {
			t.Run(query, func(t *testing.T) {
				require.Equal(t, want, slugs(listFeatures(t, query)))
			})
		}
	})

	t.Run("BothTogether_AFeatureMustSatisfyBoth", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		declareLinkedCatalogue(t)

		for query, want := range map[string][]string{
			"?flag=new-dashboard&entitlement=seats":    {"csv-export"},
			"?flag=new-dashboard&entitlement=storage":  {"csv-export"},
			"?flag=export-formats&entitlement=storage": {"pdf-export"},
			// pdf-export has the flag but not seats, and dashboards has seats
			// but no flag: no Feature has both.
			"?flag=export-formats&entitlement=seats":             {},
			"?flag=unused-flag&entitlement=seats":                {},
			"?flag=new-dashboard&entitlement=unused-entitlement": {},
		} {
			t.Run(query, func(t *testing.T) {
				require.Equal(t, want, slugs(listFeatures(t, query)))
			})
		}
	})

	t.Run("TheyCombineWithTheExistingFilters", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		declareLinkedCatalogue(t)

		for query, want := range map[string][]string{
			"?entitlement=seats&stage=GA":                                    {"dashboards"},
			"?entitlement=seats&stage=PLANNED":                               {"webhooks", "audit-log", "csv-export"},
			"?entitlement=seats&stage=ARCHIVED":                              {},
			"?entitlement=seats&tag=export":                                  {"csv-export"},
			"?entitlement=seats&tag=reporting":                               {"dashboards", "csv-export"},
			"?entitlement=storage&stage=BETA&tag=export":                     {"pdf-export"},
			"?flag=new-dashboard&stage=BETA":                                 {},
			"?flag=export-formats&stage=BETA&stage=GA":                       {"pdf-export"},
			"?flag=new-dashboard&entitlement=seats&tag=export&stage=PLANNED": {"csv-export"},
		} {
			t.Run(query, func(t *testing.T) {
				require.Equal(t, want, slugs(listFeatures(t, query)))
			})
		}
	})

	t.Run("AnUnknownSlug_IsAnEmptyPageNotA404", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		declareLinkedCatalogue(t)

		for _, query := range []string{"?flag=no-such-flag", "?entitlement=no-such-entitlement", "?flag=no-such-flag&entitlement=seats"} {
			t.Run(query, func(t *testing.T) {
				page := members(t, answer(t, call(t, http.MethodGet, "/features"+query, nil), http.StatusOK))
				require.Equal(t, []any{}, page["items"])
				require.Equal(t, false, page["hasMore"])
				require.NotContains(t, page, "nextCursor")
			})
		}
	})

	t.Run("AnEndedLinkDoesNotMatch", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		declareLinkedCatalogue(t)

		unlinkFlag(t, "csv-export", "new-dashboard")
		unlinkEntitlement(t, "csv-export", "seats")

		require.Empty(t, listFeatures(t, "?flag=new-dashboard").Items, "the Feature still has the ended link, which does not count")
		require.Equal(t, []string{"webhooks", "audit-log", "dashboards"}, slugs(listFeatures(t, "?entitlement=seats")))
		require.Equal(t, []string{"pdf-export", "csv-export"}, slugs(listFeatures(t, "?entitlement=storage")), "its other link is untouched")
		require.Len(t, linkedFlags(t, "csv-export", true), 1, "the ended link is kept")
	})

	t.Run("AFlagServesTheFeatureItIsLinkedToNow", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		declareLinkedCatalogue(t)

		unlinkFlag(t, "csv-export", "new-dashboard")
		linkFlag(t, "audit-log", "new-dashboard", nil)

		require.Equal(t, []string{"audit-log"}, slugs(listFeatures(t, "?flag=new-dashboard")),
			"csv-export had it once, and its ended link does not match")
	})

	t.Run("ARenamedFlagIsFoundByItsNewSlug", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		declareLinkedCatalogue(t)

		renameFlag(t, "new-dashboard", "dashboard-v2", "Dashboard v2")

		require.Equal(t, []string{"csv-export"}, slugs(listFeatures(t, "?flag=dashboard-v2")))
		require.Empty(t, listFeatures(t, "?flag=new-dashboard").Items)
	})

	t.Run("ADeletedFlagOrEntitlementMatchesNothing", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		declareLinkedCatalogue(t)

		require.Equal(t, http.StatusNoContent, deleteFlag(t, "new-dashboard").StatusCode)
		require.Equal(t, http.StatusNoContent, deleteEntitlement(t, "storage").StatusCode)

		require.Empty(t, listFeatures(t, "?flag=new-dashboard").Items)
		require.Empty(t, listFeatures(t, "?entitlement=storage").Items)
		require.Equal(t, []string{"pdf-export"}, slugs(listFeatures(t, "?flag=export-formats")), "another flag's link is untouched")
	})

	t.Run("TheCursorFollowsTheListUnderAFilter", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		declareLinkedCatalogue(t)

		for query, want := range map[string][][]string{
			"entitlement=seats&limit=1":                    {{"webhooks"}, {"audit-log"}, {"dashboards"}, {"csv-export"}},
			"entitlement=seats&limit=3":                    {{"webhooks", "audit-log", "dashboards"}, {"csv-export"}},
			"entitlement=seats&limit=2":                    {{"webhooks", "audit-log"}, {"dashboards", "csv-export"}},
			"entitlement=storage&limit=1":                  {{"pdf-export"}, {"csv-export"}},
			"entitlement=seats&tag=reporting&limit=1":      {{"dashboards"}, {"csv-export"}},
			"flag=new-dashboard&limit=1":                   {{"csv-export"}},
			"flag=new-dashboard&entitlement=seats&limit=1": {{"csv-export"}},
		} {
			t.Run(query, func(t *testing.T) {
				require.Equal(t, want, walkFeatures(t, query))
			})
		}

		// A cursor taken under one filter is a position in the list, not in
		// the filter: resumed under another it lists what follows it there.
		first := listFeatures(t, "?entitlement=seats&limit=1")
		require.NotNil(t, first.NextCursor)
		require.Equal(t, []string{"audit-log", "sso", "dashboards", "pdf-export", "csv-export"}, slugs(listFeatures(t, "?cursor="+*first.NextCursor)))
		require.Equal(t, []string{"audit-log", "dashboards", "csv-export"}, slugs(listFeatures(t, "?entitlement=seats&cursor="+*first.NextCursor)))
	})

	t.Run("TheFilteredListAnswersEachFeatureAsAReadDoes", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		declareLinkedCatalogue(t)

		for _, listed := range listFeatures(t, "?entitlement=seats").Items {
			require.Equal(t, getFeature(t, listed.Slug), *listed)
		}
	})

	t.Run("AnotherOrganization", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		declareLinkedCatalogue(t)
		neighbourID, neighbour := newNeighbourOrganization(t)
		newFeatureOn(t, neighbour, minimal("their-feature"))
		newFlagOn(t, neighbourID, "new-dashboard")
		newEntitlementOn(t, neighbourID, "seats", kindNumber)
		newEntitlementOn(t, neighbourID, "theirs-only", kindNumber)
		newFlagOn(t, neighbourID, "theirs-only-flag")
		for _, path := range []string{
			"/features/their-feature/feature-flags/new-dashboard",
			"/features/their-feature/feature-flags/theirs-only-flag",
			"/features/their-feature/entitlements/seats",
			"/features/their-feature/entitlements/theirs-only",
		} {
			require.Equal(t, http.StatusOK, callOn(t, neighbour, http.MethodPut, path, nil).StatusCode, path)
		}
		theirs := func(query string) []string {
			t.Helper()
			return slugs(commonfixture.AssertJSONResponse[pagination.Page[*schema.Feature]](t,
				callOn(t, neighbour, http.MethodGet, "/features"+query, nil), http.StatusOK))
		}

		// The same slug names another object in each organization: each side
		// finds its own Features only.
		require.Equal(t, []string{"csv-export"}, slugs(listFeatures(t, "?flag=new-dashboard")))
		require.Equal(t, []string{"their-feature"}, theirs("?flag=new-dashboard"))
		require.Equal(t, []string{"webhooks", "audit-log", "dashboards", "csv-export"}, slugs(listFeatures(t, "?entitlement=seats")))
		require.Equal(t, []string{"their-feature"}, theirs("?entitlement=seats"))
		// A slug only they have is unknown here, and the other way round.
		require.Empty(t, listFeatures(t, "?flag=theirs-only-flag").Items)
		require.Empty(t, listFeatures(t, "?entitlement=theirs-only").Items)
		require.Empty(t, theirs("?flag=export-formats"))
		require.Empty(t, theirs("?entitlement=storage"))
	})

	t.Run("ASlugOutOfBounds_IsRefused", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		for _, query := range []string{
			"?flag=a", "?entitlement=a", "?flag=New-Dashboard", "?entitlement=Seats",
			"?flag=-flag", "?entitlement=seats-", "?flag=new%20dashboard", "?entitlement=a%00b",
			"?flag=" + strings.Repeat("f", 101), "?entitlement=" + strings.Repeat("e", 101),
		} {
			t.Run(query, func(t *testing.T) {
				requireProblem(t, call(t, http.MethodGet, "/features"+query, nil), http.StatusUnprocessableEntity, "UNPROCESSABLE")
			})
		}
		// An empty value is no value: the filter is not given.
		newFeature(t, minimal("csv-export"))
		require.Equal(t, []string{"csv-export"}, slugs(listFeatures(t, "?flag=&entitlement=")))
		// The longest slug the other routes take is a valid filter.
		require.Empty(t, listFeatures(t, "?flag="+strings.Repeat("f", 100)).Items)
		require.Empty(t, listFeatures(t, "?entitlement=ab").Items)
	})
}
