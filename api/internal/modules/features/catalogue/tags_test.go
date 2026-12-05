package catalogue

import (
	"fmt"
	"reflect"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
)

func TestNormalizeTagsDeduplicatesAndSorts(t *testing.T) {
	tags, err := NormalizeTags([]string{"reporting", "beta", "reporting", "csv-export", "2027", "beta"})
	require.NoError(t, err)
	require.Equal(t, []string{"2027", "beta", "csv-export", "reporting"}, tags)
}

// A nil list is stored as an empty one: pgx would send nil as NULL, which
// the NOT NULL column refuses, and the contract promises an array.
func TestNormalizeTagsNeverAnswersNil(t *testing.T) {
	for _, given := range [][]string{nil, {}} {
		tags, err := NormalizeTags(given)
		require.NoError(t, err)
		require.NotNil(t, tags)
		require.Empty(t, tags)
	}
}

func TestNormalizeTagsRefusesAMalformedTag(t *testing.T) {
	for _, tag := range []string{"", "Beta", "a--b", "-a", "a-", "a b", "a_b", "é", strings.Repeat("a", MaxTagLength+1)} {
		t.Run(tag, func(t *testing.T) {
			_, err := NormalizeTags([]string{"ok", tag})
			require.Error(t, err)
		})
	}
	tags, err := NormalizeTags([]string{strings.Repeat("a", MaxTagLength)})
	require.NoError(t, err)
	require.Len(t, tags, 1)
}

func TestNormalizeTagsCountsTheTagsItKeeps(t *testing.T) {
	distinct := func(n int) []string {
		tags := make([]string, n)
		for i := range tags {
			tags[i] = fmt.Sprintf("tag-%02d", i)
		}
		return tags
	}
	_, err := NormalizeTags(distinct(MaxTags + 1))
	require.Error(t, err)

	tags, err := NormalizeTags(append(distinct(MaxTags), distinct(5)...))
	require.NoError(t, err)
	require.Len(t, tags, MaxTags)
}

// The bounds the contract publishes are the ones NormalizeTags holds.
func TestTagBoundsAgreeWithTheContract(t *testing.T) {
	field, ok := reflect.TypeFor[schema.Feature]().FieldByName("Tags")
	require.True(t, ok)
	require.Equal(t, tagPattern.String(), field.Tag.Get("pattern"))
	require.Equal(t, fmt.Sprint(MaxTags), field.Tag.Get("maxItems"))
	require.Equal(t, fmt.Sprint(MaxTagLength), field.Tag.Get("maxLength"))
}
