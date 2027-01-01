package features_test

import (
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	usersdb "github.com/kaitencloud/kaiten/api/internal/modules/users/infrastructure/db"
	shared "github.com/kaitencloud/kaiten/api/internal/shared/user"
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

	// createdBy and updatedBy are read from their own columns, each with its
	// user's name: the suite's one caller is set as the creator, and the row's
	// last editor is put on a second user, so that a join that read the wrong
	// column would answer the wrong name.
	t.Run("TheAuthors_AreTheCreatorAndTheLastEditor", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		created := newFeature(t, minimal("csv-export"))
		caller := shared.User{ID: testDb.DefaultData.UserID, Name: testDb.DefaultData.Name}
		require.Equal(t, caller, created.CreatedBy)
		require.Equal(t, caller, created.UpdatedBy, "the creator is the last editor until someone else changes it")

		email := "editor-" + uuid.NewString() + "@example.com"
		editor, err := usersdb.New(testServer.Dependencies.DB).CreateUser(t.Context(), usersdb.CreateUserParams{
			ID: nil, ExternalID: "ext-" + uuid.NewString(), Email: &email, Name: "Feature Editor",
		})
		require.NoError(t, err)
		_, err = testServer.Dependencies.DB.Exec(t.Context(),
			`UPDATE feature SET updated_by_id = $1 WHERE organization_id = $2 AND slug = 'csv-export'`,
			editor.ID, testDb.DefaultData.OrganizationID)
		require.NoError(t, err)

		edited := shared.User{ID: editor.ID, Name: "Feature Editor"}
		read := getFeature(t, "csv-export")
		require.Equal(t, caller, read.CreatedBy)
		require.Equal(t, edited, read.UpdatedBy)
		listed := listFeatures(t, "").Items
		require.Len(t, listed, 1)
		require.Equal(t, read, *listed[0], "the list answers the authors the read does")
	})
}
