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
	newRelease(t, "v2-5-0", "2.5.0")
	newFlag(t, "new-dashboard")
	newFlag(t, "export-formats")
	newEntitlement(t, "seats")
	newEntitlement(t, "storage")
	newEntitlementOn(t, testDb.DefaultData.OrganizationID, "all-credits", kindCombined)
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
			linkedEntitlements(t, "csv-export", true)
			linkedReleases(t, "csv-export", true)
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
		{"ALinkOfAnEntitlement", func(t *testing.T) {
			linkEntitlement(t, "csv-export", "seats")
		}, []kaitenevents.Metadata{events.FeatureLinkedEntitlementsChanged}},
		{"TheSameEntitlementLinkAgain", func(t *testing.T) {
			linkEntitlement(t, "csv-export", "seats")
		}, nil},
		{"TheSameEntitlementOnAnotherFeature", func(t *testing.T) {
			linkEntitlement(t, "sketch", "seats")
		}, []kaitenevents.Metadata{events.FeatureLinkedEntitlementsChanged}},
		{"ASecondEntitlement", func(t *testing.T) {
			linkEntitlement(t, "csv-export", "storage")
		}, []kaitenevents.Metadata{events.FeatureLinkedEntitlementsChanged}},
		{"RefusedEntitlementLinks", func(t *testing.T) {
			requireProblem(t, putEntitlementLink(t, "sketch", "missing-entitlement"), http.StatusNotFound, "LinkFeatureToEntitlement.EntitlementNotFound")
			requireProblem(t, putEntitlementLink(t, "missing-feature", "seats"), http.StatusNotFound, "LinkFeatureToEntitlement.NotFound")
			requireProblem(t, putEntitlementLink(t, "csv-export", "all-credits"), http.StatusUnprocessableEntity, "LinkFeatureToEntitlement.EntitlementIsCombined")
		}, nil},
		{"AnEntitlementUnlink", func(t *testing.T) {
			unlinkEntitlement(t, "csv-export", "storage")
		}, []kaitenevents.Metadata{events.FeatureLinkedEntitlementsChanged}},
		{"RefusedEntitlementUnlinks", func(t *testing.T) {
			requireProblem(t, call(t, http.MethodDelete, entitlementLinkPath("csv-export", "storage"), nil), http.StatusNotFound, "UnlinkFeatureFromEntitlement.NotLinked")
			requireProblem(t, call(t, http.MethodDelete, entitlementLinkPath("csv-export", "missing-entitlement"), nil), http.StatusNotFound, "UnlinkFeatureFromEntitlement.EntitlementNotFound")
			requireProblem(t, call(t, http.MethodDelete, entitlementLinkPath("missing-feature", "seats"), nil), http.StatusNotFound, "UnlinkFeatureFromEntitlement.NotFound")
		}, nil},
		{"ANamedRelease", func(t *testing.T) {
			linkRelease(t, "csv-export", "v2-5-0")
		}, []kaitenevents.Metadata{events.FeatureCarriedChanged}},
		{"TheSameReleaseAgain", func(t *testing.T) {
			linkRelease(t, "csv-export", "v2-5-0")
		}, nil},
		{"TheSameReleaseOnAnotherFeature", func(t *testing.T) {
			linkRelease(t, "sketch", "v2-5-0")
		}, []kaitenevents.Metadata{events.FeatureCarriedChanged}},
		{"RefusedReleaseLinks", func(t *testing.T) {
			requireProblem(t, putReleaseLink(t, "sketch", "v9-9-9"), http.StatusNotFound, "LinkFeatureToRelease.ReleaseNotFound")
			requireProblem(t, putReleaseLink(t, "missing-feature", "v2-5-0"), http.StatusNotFound, "LinkFeatureToRelease.NotFound")
		}, nil},
		{"AWithdrawal", func(t *testing.T) {
			unlinkRelease(t, "csv-export", "v2-5-0")
		}, []kaitenevents.Metadata{events.FeatureCarriedChanged}},
		{"RefusedWithdrawals", func(t *testing.T) {
			requireProblem(t, call(t, http.MethodDelete, releaseLinkPath("csv-export", "v2-5-0"), nil), http.StatusNotFound, "UnlinkFeatureFromRelease.NotLinked")
			requireProblem(t, call(t, http.MethodDelete, releaseLinkPath("csv-export", "v9-9-9"), nil), http.StatusNotFound, "UnlinkFeatureFromRelease.ReleaseNotFound")
			requireProblem(t, call(t, http.MethodDelete, releaseLinkPath("missing-feature", "v2-5-0"), nil), http.StatusNotFound, "UnlinkFeatureFromRelease.NotFound")
		}, nil},
		{"ADelete", func(t *testing.T) {
			require.Equal(t, http.StatusNoContent, call(t, http.MethodDelete, "/features/sketch", nil).StatusCode)
		}, []kaitenevents.Metadata{events.FeatureDeleted}},
		{"ADeleteOfAFeatureThatHasALink", func(t *testing.T) {
			newFeature(t, minimal("scratch"))
			linkFlag(t, "scratch", "export-formats", nil)
			linkEntitlement(t, "scratch", "storage")
			linkRelease(t, "scratch", "v2-5-0")
			require.Equal(t, http.StatusNoContent, call(t, http.MethodDelete, "/features/scratch", nil).StatusCode)
		}, []kaitenevents.Metadata{events.FeatureCreated, events.FeatureLinkedFlagsChanged, events.FeatureLinkedEntitlementsChanged, events.FeatureCarriedChanged, events.FeatureDeleted}},
		{"ArchivingWhileInstancesAreGranted", func(t *testing.T) {
			newFeature(t, minimal("granted"))
			linkEntitlement(t, "granted", "seats")
			newGrantedInstance(t, map[string]anyBody{"seats": number(5)})
			requireGrantedWarning(t, archive(t, "granted"), 1)
		}, []kaitenevents.Metadata{events.FeatureCreated, events.FeatureLinkedEntitlementsChanged, events.FeatureStageChanged}},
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
				for _, word := range []string{schema.WarningGAWithoutCarrier, schema.WarningArchivedWithGrantedInstances, schema.WarningArchivedWithCarryingZones, "instanceCount", "zoneCount"} {
					require.NotContains(t, string(event.Data), word, "a warning is answered once and recorded nowhere")
				}
			}
		})
	}
}
