package features_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	kaitenevents "github.com/kaitencloud/kaiten/api/internal/infrastructure/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
)

// TestFeatureEvents walks a Feature through every operation and checks the
// outbox rows each one leaves: one event per fact, of its name and type, and
// none for a read, a refusal, or a write that changes nothing.
func TestFeatureEvents(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newRelease(t, "v2-4-0", "2.4.0")
	newFlag(t, "new-dashboard")
	newFlag(t, "export-formats")
	quarter := with(minimal("csv-export"), map[string]any{"name": "CSV export", "target": target(schema.GA, "2027-Q1")})

	for _, step := range []struct {
		name  string
		write func(t *testing.T)
		want  []kaitenevents.Metadata
	}{
		{"ACreateWithATarget", func(t *testing.T) {
			newFeature(t, with(minimal("csv-export"), map[string]any{"target": target(schema.GA, "2027-Q1")}))
		}, []kaitenevents.Metadata{events.FeatureCreated}},
		{"Reads", func(t *testing.T) {
			getFeature(t, "csv-export")
			listFeatures(t, "?stage=PLANNED")
			history(t, "csv-export")
			linkedFlags(t, "csv-export", true)
		}, nil},
		{"APutOfTheName", func(t *testing.T) { putFeature(t, "csv-export", quarter) }, []kaitenevents.Metadata{events.FeatureUpdated}},
		{"APutThatChangesNothing", func(t *testing.T) { putFeature(t, "csv-export", quarter) }, nil},
		{"APutOfTheTarget", func(t *testing.T) {
			putFeature(t, "csv-export", with(quarter, map[string]any{"target": target(schema.GA, "2027-Q2")}))
		}, []kaitenevents.Metadata{events.FeatureTargetChanged}},
		{"APutOfTheTagsThatRemovesTheTarget", func(t *testing.T) {
			putFeature(t, "csv-export", map[string]any{"slug": "csv-export", "name": "CSV export", "tags": []string{"reporting"}})
		}, []kaitenevents.Metadata{events.FeatureUpdated, events.FeatureTargetChanged}},
		{"RefusedPuts", func(t *testing.T) {
			requireProblem(t, call(t, http.MethodPut, "/features/csv-export", with(minimal("csv-export"), map[string]any{"stage": "GA"})),
				http.StatusUnprocessableEntity, "UpdateFeature.StageNotSettable")
			requireProblem(t, call(t, http.MethodPut, "/features/csv-export", minimal("renamed")),
				http.StatusUnprocessableEntity, "UpdateFeature.ImmutableSlug")
		}, nil},
		{"AChangeOfStage", func(t *testing.T) {
			moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Alpha, ReleaseSlug: ptr.To("v2-4-0")})
		}, []kaitenevents.Metadata{events.FeatureStageChanged}},
		{"RefusedChangesOfStage", func(t *testing.T) {
			requireProblem(t, call(t, http.MethodPost, "/features/csv-export/change-stage", schema.FeatureStageChange{Stage: schema.Alpha}),
				http.StatusConflict, "ChangeFeatureStage.AlreadyInStage")
			requireProblem(t, call(t, http.MethodPost, "/features/csv-export/change-stage",
				schema.FeatureStageChange{Stage: schema.GA, ReleaseSlug: ptr.To("v9-9-9")}),
				http.StatusNotFound, "ChangeFeatureStage.ReleaseNotFound")
		}, nil},
		{"Archiving", func(t *testing.T) {
			moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Archived, Note: ptr.To("Replaced by the exports page")})
		}, []kaitenevents.Metadata{events.FeatureStageChanged}},
		{"ARefusedDelete", func(t *testing.T) {
			requireProblem(t, call(t, http.MethodDelete, "/features/csv-export", nil), http.StatusConflict, "DeleteFeature.LeftPlanned")
		}, nil},
		{"ARefusedCreate", func(t *testing.T) {
			requireProblem(t, call(t, http.MethodPost, "/features", minimal("csv-export")), http.StatusConflict, "CreateFeature.SlugConflict")
		}, nil},
		{"ACreateAtGA", func(t *testing.T) {
			newFeature(t, with(minimal("sso"), map[string]any{"stage": schema.GA}))
		}, []kaitenevents.Metadata{events.FeatureCreated}},
		{"ACreateAtPlanned", func(t *testing.T) { newFeature(t, minimal("sketch")) }, []kaitenevents.Metadata{events.FeatureCreated}},
		{"ALinkOfAFlag", func(t *testing.T) {
			linkFlag(t, "csv-export", "new-dashboard", role(schema.RoleGating))
		}, []kaitenevents.Metadata{events.FeatureLinkedFlagsChanged}},
		{"TheSameLinkAgain", func(t *testing.T) {
			linkFlag(t, "csv-export", "new-dashboard", role(schema.RoleGating))
		}, nil},
		{"AChangeOfRole", func(t *testing.T) {
			linkFlag(t, "csv-export", "new-dashboard", role(schema.RoleRollout))
		}, []kaitenevents.Metadata{events.FeatureLinkedFlagsChanged}},
		{"ASecondFlag", func(t *testing.T) {
			linkFlag(t, "csv-export", "export-formats", nil)
		}, []kaitenevents.Metadata{events.FeatureLinkedFlagsChanged}},
		{"RefusedLinks", func(t *testing.T) {
			requireProblem(t, putFlagLink(t, "sketch", "new-dashboard", nil), http.StatusConflict, "LinkFeatureToFlag.FlagLinkedElsewhere")
			requireProblem(t, putFlagLink(t, "sketch", "missing-flag", nil), http.StatusNotFound, "LinkFeatureToFlag.FlagNotFound")
			requireProblem(t, putFlagLink(t, "missing-feature", "new-dashboard", nil), http.StatusNotFound, "LinkFeatureToFlag.NotFound")
			requireProblem(t, putFlagLink(t, "csv-export", "new-dashboard", roleBody("OBSERVER")), http.StatusUnprocessableEntity, "LinkFeatureToFlag.InvalidRole")
		}, nil},
		{"AnUnlink", func(t *testing.T) {
			unlinkFlag(t, "csv-export", "export-formats")
		}, []kaitenevents.Metadata{events.FeatureLinkedFlagsChanged}},
		{"RefusedUnlinks", func(t *testing.T) {
			requireProblem(t, call(t, http.MethodDelete, flagLinkPath("csv-export", "export-formats"), nil), http.StatusNotFound, "UnlinkFeatureFromFlag.NotLinked")
			requireProblem(t, call(t, http.MethodDelete, flagLinkPath("csv-export", "missing-flag"), nil), http.StatusNotFound, "UnlinkFeatureFromFlag.FlagNotFound")
			requireProblem(t, call(t, http.MethodDelete, flagLinkPath("missing-feature", "new-dashboard"), nil), http.StatusNotFound, "UnlinkFeatureFromFlag.NotFound")
		}, nil},
		{"ADelete", func(t *testing.T) {
			require.Equal(t, http.StatusNoContent, call(t, http.MethodDelete, "/features/sketch", nil).StatusCode)
		}, []kaitenevents.Metadata{events.FeatureDeleted}},
		{"ADeleteOfAFeatureThatHasALink", func(t *testing.T) {
			newFeature(t, minimal("scratch"))
			linkFlag(t, "scratch", "export-formats", nil)
			require.Equal(t, http.StatusNoContent, call(t, http.MethodDelete, "/features/scratch", nil).StatusCode)
		}, []kaitenevents.Metadata{events.FeatureCreated, events.FeatureLinkedFlagsChanged, events.FeatureDeleted}},
	} {
		t.Run(step.name, func(t *testing.T) {
			mark := markOutbox(t)

			step.write(t)

			added := featureEventsSince(t, mark)
			requireEvents(t, added, step.want...)
			for _, event := range added {
				require.True(t, strings.HasPrefix(event.EventType, "com.kaiten.feature.v1."), event.EventType)
				// The console narrows a flag's audit tab by these substrings.
				for _, flagLike := range []string{"feature_flag", "featureflag"} {
					require.NotContains(t, strings.ToLower(event.EventName), flagLike)
					require.NotContains(t, strings.ToLower(event.EventType), flagLike)
				}
				require.NotContains(t, string(event.Data), "warnings", "a warning is answered once and recorded nowhere")
			}
		})
	}
}
