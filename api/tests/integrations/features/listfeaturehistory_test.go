package features_test

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/pagination"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
)

// recordFiveEntries gives csv-export a history of five entries, written in
// this order:
//
//	STAGE   none -> PLANNED      (the creation)
//	TARGET  none -> GA 2027-Q1   (the creation)
//	STAGE   PLANNED -> ALPHA
//	TARGET  GA 2027-Q1 -> GA 2027-H2
//	STAGE   ALPHA -> BETA
func recordFiveEntries(t *testing.T) {
	t.Helper()
	newFeature(t, with(minimal("csv-export"), map[string]any{"target": target(schema.GA, "2027-Q1")}))
	moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Alpha})
	putFeature(t, "csv-export", with(minimal("csv-export"), map[string]any{"target": target(schema.GA, "2027-H2")}))
	moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Beta})
}

func TestListFeatureHistory(t *testing.T) {
	t.Run("NewestFirst_InTheOrderTheEntriesWereRecorded", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		recordFiveEntries(t)

		entries := history(t, "csv-export")

		require.Len(t, entries, 5)
		quarter := &schema.FeatureTarget{Stage: schema.GA, Period: "2027-Q1"}
		half := &schema.FeatureTarget{Stage: schema.GA, Period: "2027-H2"}
		require.Equal(t, &schema.FeatureStageMove{From: ptr.To(schema.Alpha), To: schema.Beta}, entries[0].Stage)
		require.Equal(t, &schema.FeatureTargetMove{From: quarter, To: half}, entries[1].Target)
		require.Equal(t, &schema.FeatureStageMove{From: ptr.To(schema.Planned), To: schema.Alpha}, entries[2].Stage)
		require.Equal(t, &schema.FeatureTargetMove{From: nil, To: quarter}, entries[3].Target)
		require.Equal(t, &schema.FeatureStageMove{From: nil, To: schema.Planned}, entries[4].Stage)
		for i, kind := range []schema.HistoryKind{schema.KindStage, schema.KindTarget, schema.KindStage, schema.KindTarget, schema.KindStage} {
			require.Equal(t, kind, entries[i].Kind, "entry %d", i)
		}

		ids := map[uuid.UUID]bool{}
		for i, entry := range entries {
			ids[entry.ID] = true
			require.Equal(t, testDb.DefaultData.UserID, entry.By.ID)
			require.Equal(t, testDb.DefaultData.Name, entry.By.Name)
			if i > 0 {
				require.False(t, entry.OccurredAt.After(entries[i-1].OccurredAt), "entry %d is dated after a newer one", i)
			}
		}
		require.Len(t, ids, 5)
	})

	t.Run("ThePagesFollowTheCursorThroughEveryEntryOnce", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		recordFiveEntries(t)
		all := history(t, "csv-export")

		for limit, pages := range map[int]int{1: 5, 2: 3, 4: 2, 5: 1, 6: 1} {
			t.Run(fmt.Sprintf("limit=%d", limit), func(t *testing.T) {
				var walked []*schema.FeatureHistoryEntry
				cursor := ""
				for read := 1; ; read++ {
					page := historyPage(t, "csv-export", fmt.Sprintf("?limit=%d%s", limit, cursor))
					walked = append(walked, page.Items...)
					if !page.HasMore {
						require.Nil(t, page.NextCursor)
						require.Equal(t, pages, read)
						break
					}
					require.Len(t, page.Items, limit)
					require.Less(t, read, 10, "the pages never end")
					key, err := pagination.Decode[map[string]any](*page.NextCursor)
					require.NoError(t, err)
					require.Equal(t, map[string]any{"id": page.Items[limit-1].ID.String()}, key,
						"the cursor names the page's last entry by its id, and carries no seq")
					cursor = "&cursor=" + *page.NextCursor
				}
				require.Equal(t, all, walked)
			})
		}
	})

	t.Run("WithoutALimit_APageHoldsFifty", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		for i := range 50 {
			stage := schema.Alpha
			if i%2 == 1 {
				stage = schema.Beta
			}
			moveTo(t, "csv-export", schema.FeatureStageChange{Stage: stage})
		}

		first := historyPage(t, "csv-export", "")
		require.Len(t, first.Items, 50)
		require.True(t, first.HasMore)
		second := historyPage(t, "csv-export", "?cursor="+*first.NextCursor)
		require.Len(t, second.Items, 1)
		require.False(t, second.HasMore)
		require.Nil(t, second.Items[0].Stage.From, "the last entry is the creation")
	})

	t.Run("AnInvalidCursor_IsRefused", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		// Two entries in each history, so that each has a next page.
		twoEntries := func(slug string) map[string]any {
			return with(minimal(slug), map[string]any{"target": target(schema.GA, "2027-Q1")})
		}
		newFeature(t, twoEntries("csv-export"))
		newFeature(t, twoEntries("pdf-export"))
		_, theirServer := newNeighbourOrganization(t)
		newFeatureOn(t, theirServer, twoEntries("csv-export"))

		listCursor := listFeatures(t, "?limit=1").NextCursor
		require.NotNil(t, listCursor)
		pdfCursor := historyPage(t, "pdf-export", "?limit=1").NextCursor
		require.NotNil(t, pdfCursor)
		theirCursor := decode[pagination.Page[*schema.FeatureHistoryEntry]](t,
			answer(t, callOn(t, theirServer, http.MethodGet, "/features/csv-export/history?limit=1", nil), http.StatusOK)).NextCursor
		require.NotNil(t, theirCursor)
		encode := func(key any) string {
			t.Helper()
			token, err := pagination.Encode(key)
			require.NoError(t, err)
			return token
		}

		for name, cursor := range map[string]string{
			"Garbage":                    "garbage!",
			"NotJSON":                    "bm90LWpzb24", // "not-json", encoded
			"AnEmptyObject":              "e30",         // {}, encoded
			"ANilID":                     encode(map[string]string{"id": uuid.Nil.String()}),
			"AnIDThatIsNotAUUID":         encode(map[string]string{"id": "csv-export"}),
			"ASeq":                       encode(map[string]int64{"seq": 1}),
			"AnUnknownEntry":             encode(map[string]string{"id": uuid.NewString()}),
			"AnotherFeaturesCursor":      *pdfCursor,
			"AnotherOrganizationsCursor": *theirCursor,
			"TheFeatureListsCursor":      *listCursor,
		} {
			t.Run(name, func(t *testing.T) {
				requireProblem(t, call(t, http.MethodGet, "/features/csv-export/history?cursor="+cursor, nil),
					http.StatusBadRequest, "ListFeatureHistory.InvalidCursor")
			})
		}

		// In its own Feature's history, the same cursor reads the next page.
		next := historyPage(t, "pdf-export", "?cursor="+*pdfCursor)
		require.Len(t, next.Items, 1)
		require.Nil(t, next.Items[0].Stage.From, "the oldest entry is the creation")
	})

	t.Run("AnOutOfBoundsLimit_IsRefused", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))

		for _, query := range []string{"?limit=0", "?limit=201", "?limit=all"} {
			requireProblem(t, call(t, http.MethodGet, "/features/csv-export/history"+query, nil),
				http.StatusUnprocessableEntity, "UNPROCESSABLE")
		}
	})

	t.Run("AnUnknownFeature_IsNotFound", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))

		requireProblem(t, call(t, http.MethodGet, "/features/pdf-export/history", nil), http.StatusNotFound, "ListFeatureHistory.NotFound")
	})

	t.Run("EachFeatureReadsItsOwnHistory", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFeature(t, with(minimal("pdf-export"), map[string]any{"target": target(schema.Beta, "2027")}))
		moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Alpha})
		moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Beta})
		moveTo(t, "pdf-export", schema.FeatureStageChange{Stage: schema.GA})

		csv := history(t, "csv-export")
		require.Len(t, csv, 3)
		require.Equal(t, schema.Beta, csv[0].Stage.To)
		pdf := history(t, "pdf-export")
		require.Len(t, pdf, 3)
		require.Equal(t, schema.GA, pdf[0].Stage.To)
		require.Equal(t, schema.KindTarget, pdf[1].Kind)
	})
}
