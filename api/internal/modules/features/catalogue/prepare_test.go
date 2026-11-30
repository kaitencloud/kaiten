package catalogue

import (
	"errors"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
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
		"bad slug":         func(f *schema.Feature) { f.Slug = "-csv" },
		"no name":          func(f *schema.Feature) { f.Name = "" },
		"long name":        func(f *schema.Feature) { f.Name = strings.Repeat("n", 101) },
		"long description": func(f *schema.Feature) { f.Description = &long },
		"unknown stage":    func(f *schema.Feature) { f.Stage = "SHIPPED" },
		"bad tag":          func(f *schema.Feature) { f.Tags = []string{"Not A Tag"} },
		"a day as period":  func(f *schema.Feature) { f.Target = &schema.FeatureTarget{Stage: schema.GA, Period: "2027-03-01"} },
		"unknown target":   func(f *schema.Feature) { f.Target = &schema.FeatureTarget{Stage: "LATER", Period: "2027"} },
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
