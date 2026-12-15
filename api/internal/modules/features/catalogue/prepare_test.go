package catalogue

import (
	"errors"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

func feature() schema.Feature {
	return schema.Feature{Slug: "csv-export", Name: "CSV export"}
}

func TestPrepareNormalizesTagsAndReadsTheTarget(t *testing.T) {
	given := feature()
	given.Tags = []string{"reporting", "beta", "reporting"}
	given.Target = &schema.FeatureTarget{Stage: schema.GA, Period: "2027-H2"}

	draft, err := Prepare(given, "CreateFeature")
	require.NoError(t, err)
	require.Equal(t, []string{"beta", "reporting"}, draft.Tags)
	require.NotNil(t, draft.Target)
	require.Equal(t, db.FeatureTargetPeriodUnitHALF, draft.Target.Period.Unit)
	require.Empty(t, draft.Stage, "no stage named: the create decides PLANNED, the update keeps the stored one")
}

func TestPrepareLeavesWhatTheFeatureOmitsCleared(t *testing.T) {
	draft, err := Prepare(feature(), "UpdateFeature")
	require.NoError(t, err)
	require.Nil(t, draft.Description)
	require.Nil(t, draft.Target)
	require.NotNil(t, draft.Tags)
	require.Empty(t, draft.Tags)
}

func TestPrepareRefusesWithTheOperationsCode(t *testing.T) {
	long := strings.Repeat("x", 2001)
	cases := map[string]func(*schema.Feature){
		"bad slug":                     func(f *schema.Feature) { f.Slug = "-csv" },
		"no name":                      func(f *schema.Feature) { f.Name = "" },
		"long name":                    func(f *schema.Feature) { f.Name = strings.Repeat("n", 101) },
		"long description":             func(f *schema.Feature) { f.Description = &long },
		"NUL in the name":              func(f *schema.Feature) { f.Name = "CSV\x00export" },
		"bad UTF-8 in the name":        func(f *schema.Feature) { f.Name = "CSV \xff export" },
		"NUL in the description":       func(f *schema.Feature) { f.Description = ptr.To("Export\x00") },
		"bad UTF-8 in the description": func(f *schema.Feature) { f.Description = ptr.To("Export \xc3\x28") },
		"unknown stage":                func(f *schema.Feature) { f.Stage = "SHIPPED" },
		"bad tag":                      func(f *schema.Feature) { f.Tags = []string{"Not A Tag"} },
		"a day as period":              func(f *schema.Feature) { f.Target = &schema.FeatureTarget{Stage: schema.GA, Period: "2027-03-01"} },
		"unknown target":               func(f *schema.Feature) { f.Target = &schema.FeatureTarget{Stage: "LATER", Period: "2027"} },
	}
	for name, mutate := range cases {
		t.Run(name, func(t *testing.T) {
			given := feature()
			mutate(&given)
			_, err := Prepare(given, "UpdateFeature")
			var apiErr *apierrors.Error
			require.True(t, errors.As(err, &apiErr), "got %v", err)
			require.Equal(t, "UpdateFeature.InvalidFeature", apiErr.Code)
			require.Equal(t, apierrors.KindUnprocessable, apiErr.Kind)
		})
	}
}

// Storable refuses what Postgres refuses in a text column, and nothing else.
func TestStorableRefusesANULAndInvalidUTF8(t *testing.T) {
	for _, text := range []string{"", "CSV export", "Exporter en CSV, à la volée", "line\nbreak\ttab", "😀", "\u00ff"} {
		require.True(t, Storable(text), "%q", text)
	}
	for _, text := range []string{"\x00", "a\x00b", "trailing\x00", "\xff", "a\xc3\x28b", "\xed\xa0\x80"} {
		require.False(t, Storable(text), "%q", text)
	}
}
