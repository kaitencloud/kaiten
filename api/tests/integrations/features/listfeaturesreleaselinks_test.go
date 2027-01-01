package features_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/pagination"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
	"github.com/kaitencloud/kaiten/api/tests"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

// declareNamedCatalogue is declareCatalogue with Releases named, newest Feature
// first:
//
//	webhooks     PLANNED    (none)
//	audit-log    PLANNED    (none)
//	sso          ARCHIVED   security
//	dashboards   GA         reporting          v2-4-0
//	pdf-export   BETA       export, reporting  v2-4-0, v2-5-0
//	csv-export   PLANNED    export, reporting  v2-4-0
//
// The Release unused is named by no Feature.
func declareNamedCatalogue(t *testing.T) {
	t.Helper()
	declareCatalogue(t)
	newRelease(t, "v2-4-0", "2.4.0")
	newRelease(t, "v2-5-0", "2.5.0")
	newRelease(t, "unused", "9.0.0")
	linkRelease(t, "csv-export", "v2-4-0")
	linkRelease(t, "pdf-export", "v2-4-0")
	linkRelease(t, "dashboards", "v2-4-0")
	linkRelease(t, "pdf-export", "v2-5-0")
}

func TestListFeaturesByRelease(t *testing.T) {
	t.Run("ALiveEntryKeepsTheFeature", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		declareNamedCatalogue(t)

		for query, want := range map[string][]string{
			"?release=v2-4-0": {"dashboards", "pdf-export", "csv-export"},
			"?release=v2-5-0": {"pdf-export"},
			"?release=unused": {},
		} {
			t.Run(query, func(t *testing.T) {
				require.Equal(t, want, slugs(listFeatures(t, query)))
			})
		}
		for _, listed := range listFeatures(t, "?release=v2-4-0").Items {
			require.Equal(t, getFeature(t, listed.Slug), *listed, "answered as a read answers it")
		}
	})

	t.Run("AnEndedEntryDoesNotCount", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		declareNamedCatalogue(t)

		unlinkRelease(t, "pdf-export", "v2-4-0")

		require.Equal(t, []string{"dashboards", "csv-export"}, slugs(listFeatures(t, "?release=v2-4-0")),
			"pdf-export keeps the ended entry, which does not count")
		require.Equal(t, []string{"pdf-export"}, slugs(listFeatures(t, "?release=v2-5-0")), "its other entry is untouched")
		require.Len(t, linkedReleases(t, "pdf-export", true), 2, "the ended entry is kept")
	})

	t.Run("AReleaseOnlyAChangeOfStageNames_DoesNotCount", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newRelease(t, "v2-4-0", "2.4.0")
		moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Beta, ReleaseSlug: ptr.To("v2-4-0")})

		require.Empty(t, listFeatures(t, "?release=v2-4-0").Items)
	})

	t.Run("AnUnknownSlug_IsAnEmptyPageNotA404", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		declareNamedCatalogue(t)

		page := members(t, answer(t, call(t, http.MethodGet, "/features?release=no-such-release", nil), http.StatusOK))
		require.Equal(t, []any{}, page["items"])
		require.Equal(t, false, page["hasMore"])
		require.NotContains(t, page, "nextCursor")
	})

	t.Run("ItCombinesWithTheOtherFilters", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		declareNamedCatalogue(t)
		newFlag(t, "new-dashboard")
		newEntitlement(t, "seats")
		linkFlag(t, "csv-export", "new-dashboard", nil)
		linkEntitlement(t, "csv-export", "seats")
		linkEntitlement(t, "dashboards", "seats")
		linkEntitlement(t, "audit-log", "seats")

		for query, want := range map[string][]string{
			"?release=v2-4-0&stage=GA":                                                      {"dashboards"},
			"?release=v2-4-0&stage=ARCHIVED":                                                {},
			"?release=v2-4-0&tag=export":                                                    {"pdf-export", "csv-export"},
			"?release=v2-4-0&flag=new-dashboard":                                            {"csv-export"},
			"?release=v2-4-0&entitlement=seats":                                             {"dashboards", "csv-export"},
			"?release=v2-5-0&entitlement=seats":                                             {},
			"?release=v2-4-0&flag=new-dashboard&tag=security":                               {},
			"?release=v2-4-0&flag=new-dashboard&entitlement=seats&tag=export&stage=PLANNED": {"csv-export"},
		} {
			t.Run(query, func(t *testing.T) {
				require.Equal(t, want, slugs(listFeatures(t, query)))
			})
		}
	})

	t.Run("TheCursorFollowsTheListUnderTheFilter", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		declareNamedCatalogue(t)

		require.Equal(t, [][]string{{"dashboards"}, {"pdf-export"}, {"csv-export"}}, walkFeatures(t, "release=v2-4-0&limit=1"))
		require.Equal(t, [][]string{{"dashboards", "pdf-export"}, {"csv-export"}}, walkFeatures(t, "release=v2-4-0&limit=2"))
	})

	t.Run("AnotherOrganizationsReleaseOfTheSameSlug", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		declareNamedCatalogue(t)
		_, neighbour := newNeighbourOrganization(t)
		newFeatureOn(t, neighbour, minimal("their-feature"))
		newReleaseOn(t, neighbour, "v2-4-0", "2.4.0")
		newReleaseOn(t, neighbour, "theirs-only", "3.0.0")
		for _, release := range []string{"v2-4-0", "theirs-only"} {
			require.Equal(t, http.StatusOK, callOn(t, neighbour, http.MethodPut, releaseLinkPath("their-feature", release), nil).StatusCode)
		}
		theirs := func(query string) []string {
			t.Helper()
			return slugs(commonfixture.AssertJSONResponse[pagination.Page[*schema.Feature]](t,
				callOn(t, neighbour, http.MethodGet, "/features"+query, nil), http.StatusOK))
		}

		require.Equal(t, []string{"dashboards", "pdf-export", "csv-export"}, slugs(listFeatures(t, "?release=v2-4-0")))
		require.Equal(t, []string{"their-feature"}, theirs("?release=v2-4-0"))
		require.Empty(t, listFeatures(t, "?release=theirs-only").Items)
		require.Empty(t, theirs("?release=v2-5-0"))
	})

	t.Run("ASlugOutOfBounds_IsRefused", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		for _, query := range []string{
			"?release=a", "?release=V2-4-0", "?release=-v2", "?release=v2-", "?release=v2%204", "?release=a%00b",
			"?release=" + strings.Repeat("r", 101),
		} {
			t.Run(query, func(t *testing.T) {
				requireProblem(t, call(t, http.MethodGet, "/features"+query, nil), http.StatusUnprocessableEntity, "UNPROCESSABLE")
			})
		}
		// An empty value is no value: the filter is not given.
		newFeature(t, minimal("csv-export"))
		require.Equal(t, []string{"csv-export"}, slugs(listFeatures(t, "?release=")))
		require.Empty(t, listFeatures(t, "?release="+strings.Repeat("r", 100)).Items)
		require.Empty(t, listFeatures(t, "?release=ab").Items)
	})

	t.Run("ItNeedsReadFeaturesAlone", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		declareNamedCatalogue(t)
		reader := tests.NewTestServer(testDb, tests.TestServerOptions{Scopes: []string{scope.Read(scope.Features)}})
		t.Cleanup(func() { require.NoError(t, reader.Close()) })

		page := commonfixture.AssertJSONResponse[pagination.Page[*schema.Feature]](t,
			callOn(t, reader, http.MethodGet, "/features?release=v2-5-0", nil), http.StatusOK)
		require.Equal(t, []string{"pdf-export"}, slugs(page))
	})
}

// TestAReleaseDeletedAndDeclaredAgain: an entry follows the id of its Release.
// A Release declared again under the slug and the version of a deleted one is
// another Release: the old entry stays ended with its copy, and nothing is
// carried over to the new one.
func TestAReleaseDeletedAndDeclaredAgain(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newFeature(t, minimal("csv-export"))
	first := newRelease(t, "v2-4-0", "2.4.0")
	made := linkRelease(t, "csv-export", "v2-4-0")
	require.Equal(t, http.StatusNoContent, deleteRelease(t, "v2-4-0").StatusCode)
	ended := linkedReleases(t, "csv-export", true)
	require.Len(t, ended, 1)
	require.Equal(t, made.ID, ended[0].ID)

	again := newRelease(t, "v2-4-0", "2.4.0")
	require.NotEqual(t, first.ID, again.ID)

	require.Equal(t, ended, linkedReleases(t, "csv-export", true), "the old entry stays ended, with its copy")
	require.Equal(t, schema.FeatureRelease{ID: nil, Slug: "v2-4-0", Version: "2.4.0"}, ended[0].Release)
	require.Equal(t, ptr.To(schema.LinkDeleted), ended[0].EndedAs)
	require.Empty(t, linkedReleases(t, "csv-export", false), "nothing carries over")
	require.Empty(t, listFeatures(t, "?release=v2-4-0").Items, "the filter finds nothing for the new Release")

	rows := releaseLinkRows(t, testDb.DefaultData.OrganizationID)
	entries := carriedEntries(t)
	requireProblem(t, call(t, http.MethodDelete, releaseLinkPath("csv-export", "v2-4-0"), nil),
		http.StatusNotFound, "UnlinkFeatureFromRelease.NotLinked")
	require.Equal(t, rows, releaseLinkRows(t, testDb.DefaultData.OrganizationID))
	require.Equal(t, entries, carriedEntries(t))

	renamed := linkRelease(t, "csv-export", "v2-4-0")
	require.NotEqual(t, made.ID, renamed.ID, "a new entry")
	require.Equal(t, schema.FeatureRelease{ID: &again.ID, Slug: "v2-4-0", Version: "2.4.0"}, renamed.Release)
	require.Equal(t, []schema.FeatureReleaseLink{renamed, ended[0]}, linkedReleases(t, "csv-export", true),
		"the new entry and the ended one beside it")
	require.Equal(t, []string{"csv-export"}, slugs(listFeatures(t, "?release=v2-4-0")))
}
