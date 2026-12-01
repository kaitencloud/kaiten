package features_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
)

func TestGetFeature(t *testing.T) {
	t.Run("AnUnknownSlug_IsNotFound", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))

		for _, slug := range []string{"pdf-export", "CSV-EXPORT", "csv-export-2"} {
			requireProblem(t, call(t, http.MethodGet, "/features/"+slug, nil), http.StatusNotFound, "GetFeature.NotFound")
		}
	})

	t.Run("AnArchivedFeature_IsStillRead", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		archived := moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Archived}).Feature

		read := getFeature(t, "csv-export")
		require.Equal(t, *archived, read)
		require.Equal(t, schema.Archived, read.Stage)
		require.False(t, read.Deletable)
	})
}
