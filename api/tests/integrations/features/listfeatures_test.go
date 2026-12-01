package features_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/pagination"
)

// declareInOrder declares the Features one after the other, then spreads
// their creation a second apart, so that newest first is a known order
// whatever the clock's resolution: created_at carries milliseconds, and two
// creates can share one.
func declareInOrder(t *testing.T, bodies ...map[string]any) {
	t.Helper()
	for i, body := range bodies {
		newFeature(t, body)
		_, err := testServer.Dependencies.DB.Exec(t.Context(),
			`UPDATE feature SET created_at = created_at - make_interval(secs => $1) WHERE organization_id = $2 AND slug = $3`,
			float64(len(bodies)-i), testDb.DefaultData.OrganizationID, body["slug"])
		require.NoError(t, err)
	}
}

// declareCatalogue declares six Features, oldest first, and moves them to
// their stages:
//
//	csv-export   PLANNED    export, reporting
//	pdf-export   BETA       export, reporting
//	dashboards   GA         reporting
//	sso          ARCHIVED   security
//	audit-log    PLANNED    (none)
//	webhooks     PLANNED    (none), back from ALPHA
func declareCatalogue(t *testing.T) {
	t.Helper()
	declareInOrder(t,
		with(minimal("csv-export"), map[string]any{"tags": []string{"reporting", "export"}}),
		with(minimal("pdf-export"), map[string]any{"tags": []string{"export", "reporting"}}),
		with(minimal("dashboards"), map[string]any{"tags": []string{"reporting"}}),
		with(minimal("sso"), map[string]any{"tags": []string{"security"}}),
		minimal("audit-log"),
		minimal("webhooks"),
	)
	moveTo(t, "pdf-export", schema.FeatureStageChange{Stage: schema.Beta})
	moveTo(t, "dashboards", schema.FeatureStageChange{Stage: schema.GA})
	moveTo(t, "sso", schema.FeatureStageChange{Stage: schema.Archived})
	moveTo(t, "webhooks", schema.FeatureStageChange{Stage: schema.Alpha})
	moveTo(t, "webhooks", schema.FeatureStageChange{Stage: schema.Planned})
}

func TestListFeatures(t *testing.T) {
	t.Run("OverACatalogue", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		declareCatalogue(t)

		t.Run("NewestFirst_EveryStageIncluded", func(t *testing.T) {
			page := listFeatures(t, "")
			require.Equal(t, []string{"webhooks", "audit-log", "sso", "dashboards", "pdf-export", "csv-export"}, slugs(page),
				"no default filter: ARCHIVED is listed")
			require.False(t, page.HasMore)
			require.Nil(t, page.NextCursor)
			for _, listed := range page.Items {
				require.Equal(t, getFeature(t, listed.Slug), *listed, "the list answers each Feature as a read does")
			}
		})

		t.Run("EachFeatureSaysWhetherItCanBeDeleted", func(t *testing.T) {
			deletable := map[string]bool{}
			for _, listed := range listFeatures(t, "").Items {
				deletable[listed.Slug] = listed.Deletable
			}
			require.Equal(t, map[string]bool{
				"csv-export": true, "audit-log": true,
				"pdf-export": false, "dashboards": false, "sso": false,
				"webhooks": false, // back at PLANNED, but it left it
			}, deletable)
		})

		t.Run("TheStageFilter_KeepsTheFeaturesAtAnyStageGiven", func(t *testing.T) {
			for query, want := range map[string][]string{
				"?stage=GA":                     {"dashboards"},
				"?stage=GA&stage=PLANNED":       {"webhooks", "audit-log", "dashboards", "csv-export"},
				"?stage=PLANNED&stage=GA":       {"webhooks", "audit-log", "dashboards", "csv-export"},
				"?stage=ARCHIVED":               {"sso"},
				"?stage=BETA&stage=BETA":        {"pdf-export"},
				"?stage=ALPHA":                  {},
				"?stage=ALPHA&stage=DEPRECATED": {},
			} {
				t.Run(query, func(t *testing.T) {
					require.Equal(t, want, slugs(listFeatures(t, query)))
				})
			}
		})

		t.Run("TheTagFilter_KeepsTheFeaturesCarryingEveryTagGiven", func(t *testing.T) {
			for query, want := range map[string][]string{
				"?tag=reporting":                     {"dashboards", "pdf-export", "csv-export"},
				"?tag=reporting&tag=export":          {"pdf-export", "csv-export"},
				"?tag=export&tag=reporting":          {"pdf-export", "csv-export"},
				"?tag=reporting&tag=security":        {},
				"?tag=missing":                       {},
				"?stage=PLANNED&tag=export":          {"csv-export"},
				"?stage=BETA&stage=GA&tag=reporting": {"dashboards", "pdf-export"},
			} {
				t.Run(query, func(t *testing.T) {
					require.Equal(t, want, slugs(listFeatures(t, query)))
				})
			}
		})

		t.Run("AnEmptyPage_IsAnEmptyArray", func(t *testing.T) {
			page := members(t, answer(t, call(t, http.MethodGet, "/features?stage=ALPHA", nil), http.StatusOK))
			require.Equal(t, []any{}, page["items"])
			require.Equal(t, false, page["hasMore"])
			require.NotContains(t, page, "nextCursor")
		})

		t.Run("ThePagesFollowTheCursorThroughEveryFeatureOnce", func(t *testing.T) {
			for query, want := range map[string][][]string{
				"limit=2":                {{"webhooks", "audit-log"}, {"sso", "dashboards"}, {"pdf-export", "csv-export"}},
				"limit=4":                {{"webhooks", "audit-log", "sso", "dashboards"}, {"pdf-export", "csv-export"}},
				"tag=reporting&limit=2":  {{"dashboards", "pdf-export"}, {"csv-export"}},
				"stage=PLANNED&limit=1":  {{"webhooks"}, {"audit-log"}, {"csv-export"}},
				"stage=ARCHIVED&limit=1": {{"sso"}},
			} {
				t.Run(query, func(t *testing.T) {
					require.Equal(t, want, walkFeatures(t, query))
				})
			}
		})
	})

	t.Run("WithoutALimit_APageHoldsFifty", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		for i := range 51 {
			newFeature(t, minimal(fmt.Sprintf("feature-%02d", i)))
		}

		first := listFeatures(t, "")
		require.Len(t, first.Items, 50)
		require.True(t, first.HasMore)
		second := listFeatures(t, "?cursor="+*first.NextCursor)
		require.Len(t, second.Items, 1)
		require.False(t, second.HasMore)
		require.Len(t, listFeatures(t, "?limit=200").Items, 51)
	})

	t.Run("AnInvalidCursor_IsRefused", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		// Two entries in its history, so that the history has a next page.
		feature := newFeature(t, with(minimal("csv-export"), map[string]any{"target": target(schema.GA, "2027-Q1")}))
		historyCursor := historyPage(t, "csv-export", "?limit=1").NextCursor
		require.NotNil(t, historyCursor)
		encode := func(key any) string {
			t.Helper()
			token, err := pagination.Encode(key)
			require.NoError(t, err)
			return token
		}

		for name, cursor := range map[string]string{
			"Garbage":                "garbage!",
			"NotJSON":                "bm90LWpzb24", // "not-json", encoded
			"AnEmptyObject":          "e30",         // {}, encoded
			"TheHistorysCursor":      *historyCursor,
			"AZeroInstant":           encode(pagination.CreatedAtCursor{ID: feature.ID}),
			"ANilID":                 encode(pagination.CreatedAtCursor{CreatedAt: feature.CreatedAt}),
			"AnInstantAlone":         encode(map[string]time.Time{"createdAt": feature.CreatedAt}),
			"AnIDThatIsNotAUUID":     encode(map[string]string{"createdAt": feature.CreatedAt.Format(time.RFC3339Nano), "id": "csv-export"}),
			"AnInstantThatIsNotOne":  encode(map[string]string{"createdAt": "yesterday", "id": feature.ID.String()}),
			"AnObjectOfOtherMembers": encode(map[string]int64{"seq": 1}),
		} {
			t.Run(name, func(t *testing.T) {
				requireProblem(t, call(t, http.MethodGet, "/features?cursor="+cursor, nil), http.StatusBadRequest, "ListFeatures.InvalidCursor")
			})
		}

		// A position need not be a Feature's: the list resumes after it.
		later := encode(pagination.CreatedAtCursor{CreatedAt: feature.CreatedAt.Add(time.Hour), ID: uuid.New()})
		require.Equal(t, []string{"csv-export"}, slugs(listFeatures(t, "?cursor="+later)))
	})

	t.Run("AnOutOfBoundsQuery_IsRefused", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		for _, query := range []string{
			"?limit=0", "?limit=201", "?limit=many", "?stage=SHIPPED", "?stage=planned", "?stage=GA&stage=LATER",
			// A tag is filtered on as a Feature carries it; a NUL above all
			// never reaches Postgres, which answers it with an error.
			"?tag=a%00b", "?tag=export&tag=a%00b", "?tag=Reporting", "?tag=csv--export", "?tag=csv%20export",
			"?tag=" + strings.Repeat("t", 51), tagFilter(21),
		} {
			t.Run(query, func(t *testing.T) {
				requireProblem(t, call(t, http.MethodGet, "/features"+query, nil), http.StatusUnprocessableEntity, "UNPROCESSABLE")
			})
		}
	})

	t.Run("TheTagFilter_TakesTwentyTagsOfFiftyCharacters", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		longest := strings.Repeat("t", 50)
		newFeature(t, with(minimal("csv-export"), map[string]any{"tags": []string{longest}}))

		require.Equal(t, []string{"csv-export"}, slugs(listFeatures(t, "?tag="+longest)))
		require.Empty(t, listFeatures(t, tagFilter(20)).Items)
	})
}

// tagFilter is a query filtering on n distinct tags.
func tagFilter(n int) string {
	tags := make([]string, n)
	for i := range tags {
		tags[i] = fmt.Sprintf("tag=tag-%02d", i)
	}
	return "?" + strings.Join(tags, "&")
}

// walkFeatures reads every page of the list under query, following each
// page's cursor, and returns the slugs page by page.
func walkFeatures(t *testing.T, query string) [][]string {
	t.Helper()
	var pages [][]string
	cursor := ""
	for {
		page := listFeatures(t, "?"+query+cursor)
		pages = append(pages, slugs(page))
		if !page.HasMore {
			require.Nil(t, page.NextCursor, "the last page has no cursor")
			return pages
		}
		require.NotNil(t, page.NextCursor)
		require.Less(t, len(pages), 10, "the pages never end")
		cursor = "&cursor=" + *page.NextCursor
	}
}
