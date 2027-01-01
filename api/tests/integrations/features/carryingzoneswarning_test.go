package features_test

import (
	"bytes"
	"maps"
	"net/http"
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
	"github.com/kaitencloud/kaiten/api/tests"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

// zoneOn declares a deployment zone through the zones module's own route, and
// deploys the Release to it when one is given.
func zoneOn(t *testing.T, server *tests.TestServer, slug, name, zoneType string, releaseID *uuid.UUID) uuid.UUID {
	t.Helper()
	body := anyBody{"slug": slug, "name": name, "type": zoneType, "description": "A zone"}
	if releaseID != nil {
		body["releaseId"] = *releaseID
	}
	created := commonfixture.AssertJSONResponse[anyBody](t,
		callOn(t, server, http.MethodPost, "/deployment-zones", body), http.StatusCreated)
	return uuid.MustParse(created["id"].(string))
}

// zone is a production zone of the default organization.
func zone(t *testing.T, slug, name string, releaseID *uuid.UUID) uuid.UUID {
	t.Helper()
	return zoneOn(t, testServer, slug, name, "production", releaseID)
}

// deployTo puts a Release on a zone, which is what an update of the zone with
// another Release records.
func deployTo(t *testing.T, slug, name string, releaseID uuid.UUID) {
	t.Helper()
	response := call(t, http.MethodPut, "/deployment-zones/"+slug, anyBody{
		"name": name, "type": "production", "description": "A zone", "releaseId": releaseID,
	})
	require.Equal(t, http.StatusNoContent, response.StatusCode)
}

// requireZonesWarning requires the answer's one warning to be the third one,
// counting and naming zones, and the Feature to be archived all the same.
func requireZonesWarning(t *testing.T, result schema.FeatureStageChangeResult, zones ...schema.FeatureWarningZone) {
	t.Helper()
	require.Equal(t, schema.Archived, result.Feature.Stage, "a warning never refuses the move")
	require.Len(t, result.Warnings, 1)
	warning := result.Warnings[0]
	require.Equal(t, schema.WarningArchivedWithCarryingZones, warning.Code)
	require.Equal(t, ptr.To(len(zones)), warning.ZoneCount)
	require.Equal(t, zones, warning.Zones)
	require.Nil(t, warning.InstanceCount)
}

// archiveAgain moves an ARCHIVED Feature back to PLANNED and archives it once
// more, for the warning of another move.
func archiveAgain(t *testing.T, slug string) schema.FeatureStageChangeResult {
	t.Helper()
	moveTo(t, slug, schema.FeatureStageChange{Stage: schema.Planned})
	return archive(t, slug)
}

func TestArchivingWarnsOfZonesThatRunACarryingRelease(t *testing.T) {
	eu := schema.FeatureWarningZone{Slug: "eu", Name: "EU"}

	t.Run("AZoneWhoseCurrentReleaseIsNamed", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		release := newRelease(t, "v2-4-0", "2.4.0")
		linkRelease(t, "csv-export", "v2-4-0")
		zone(t, "eu", "EU", &release.ID)
		mark := markOutbox(t)

		result := archive(t, "csv-export")

		requireZonesWarning(t, result, eu)
		require.Equal(t, "1 deployment zone currently runs a Release linked to this Feature.", result.Warnings[0].Message)
		require.Equal(t, schema.Archived, getFeature(t, "csv-export").Stage)
		require.Equal(t, schema.Archived, latest(t, "csv-export").Stage.To, "the move is recorded")
		requireEvents(t, featureEventsSince(t, mark), events.FeatureStageChanged)
		requireRecordedNowhere(t, "csv-export", mark)

		requireZonesWarning(t, archiveAgain(t, "csv-export"), eu)
	})

	t.Run("OnlyTheCurrentReleaseOfAZoneIsRead", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		named := newRelease(t, "v2-4-0", "2.4.0")
		later := newRelease(t, "v2-5-0", "2.5.0")
		linkRelease(t, "csv-export", "v2-4-0")
		zone(t, "eu", "EU", &named.ID)
		deployTo(t, "eu", "EU", later.ID)

		requireNoWarning(t, archive(t, "csv-export"))

		// Rolled back to the Release that is named: it runs it again.
		deployTo(t, "eu", "EU", named.ID)
		requireZonesWarning(t, archiveAgain(t, "csv-export"), eu)
	})

	t.Run("AZoneNeverDeployed_DoesNotCount", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newRelease(t, "v2-4-0", "2.4.0")
		linkRelease(t, "csv-export", "v2-4-0")
		zone(t, "eu", "EU", nil)

		requireNoWarning(t, archive(t, "csv-export"))
	})

	t.Run("EveryZoneThatRunsOne_OfAnyType_ByNameThenID", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		first := newRelease(t, "v2-4-0", "2.4.0")
		second := newRelease(t, "v2-5-0", "2.5.0")
		other := newRelease(t, "v3-0-0", "3.0.0")
		linkRelease(t, "csv-export", "v2-4-0")
		linkRelease(t, "csv-export", "v2-5-0")
		// Declared in neither the order of the names nor that of the slugs. Zones
		// that run one Release each count, and six share a name: enough of them
		// that their order by id does not come out by chance.
		zoneOn(t, testServer, "a-zulu", "Zulu", "production", &first.ID)
		ids := map[string]uuid.UUID{}
		for _, alpha := range []struct {
			slug, zoneType string
			releaseID      uuid.UUID
		}{
			{"m-alpha", "staging", first.ID},
			{"n-alpha", "anything", second.ID},
			{"o-alpha", "production", first.ID},
			{"p-alpha", "staging", second.ID},
			{"q-alpha", "anything", first.ID},
			{"r-alpha", "production", second.ID},
		} {
			ids[alpha.slug] = zoneOn(t, testServer, alpha.slug, "Alpha", alpha.zoneType, &alpha.releaseID)
		}
		zoneOn(t, testServer, "other", "Other", "production", &other.ID)

		byID := slices.SortedFunc(maps.Keys(ids), func(a, b string) int {
			left, right := ids[a], ids[b]
			return bytes.Compare(left[:], right[:])
		})
		var want []schema.FeatureWarningZone
		for _, slug := range byID {
			want = append(want, schema.FeatureWarningZone{Slug: slug, Name: "Alpha"})
		}
		want = append(want, schema.FeatureWarningZone{Slug: "a-zulu", Name: "Zulu"})

		result := archive(t, "csv-export")

		requireZonesWarning(t, result, want...)
		require.Equal(t, "7 deployment zones currently run a Release linked to this Feature.", result.Warnings[0].Message)
	})

	t.Run("AnEndedEntryDoesNotCount", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		newFeature(t, minimal("pdf-export"))
		release := newRelease(t, "v2-4-0", "2.4.0")
		linkRelease(t, "csv-export", "v2-4-0")
		unlinkRelease(t, "csv-export", "v2-4-0")
		// Another Feature still names it: its entry is not this one's.
		linkRelease(t, "pdf-export", "v2-4-0")
		zone(t, "eu", "EU", &release.ID)

		requireNoWarning(t, archive(t, "csv-export"))
		requireZonesWarning(t, archive(t, "pdf-export"), eu)
	})

	t.Run("AReleaseOnlyAChangeOfStageNames_DoesNotCount", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		release := newRelease(t, "v2-4-0", "2.4.0")
		moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Beta, ReleaseSlug: ptr.To("v2-4-0")})
		zone(t, "eu", "EU", &release.ID)

		requireNoWarning(t, archive(t, "csv-export"))
	})

	t.Run("TheNamesNeedReadDeploymentZones_TheCountDoesNot", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		release := newRelease(t, "v2-4-0", "2.4.0")
		linkRelease(t, "csv-export", "v2-4-0")
		zone(t, "eu", "EU", &release.ID)
		zone(t, "us", "US", &release.ID)
		us := schema.FeatureWarningZone{Slug: "us", Name: "US"}

		for _, c := range []struct {
			name   string
			scopes []string
			names  bool
		}{
			{"WriteFeaturesAlone", []string{scope.Write(scope.Features)}, false},
			{"WithReadDeploymentZones", []string{scope.Write(scope.Features), scope.Read(scope.DeploymentZones)}, true},
			{"WithWriteDeploymentZones", []string{scope.Write(scope.Features), scope.Write(scope.DeploymentZones)}, true},
		} {
			t.Run(c.name, func(t *testing.T) {
				server := tests.NewTestServer(testDb, tests.TestServerOptions{Scopes: c.scopes})
				t.Cleanup(func() { require.NoError(t, server.Close()) })
				moveTo(t, "csv-export", schema.FeatureStageChange{Stage: schema.Beta})

				raw := answer(t, callOn(t, server, http.MethodPost, "/features/csv-export/change-stage",
					schema.FeatureStageChange{Stage: schema.Archived}), http.StatusOK)

				result := decode[schema.FeatureStageChangeResult](t, raw)
				require.Len(t, result.Warnings, 1)
				require.Equal(t, ptr.To(2), result.Warnings[0].ZoneCount, "the count is said to everyone")
				require.Equal(t, "2 deployment zones currently run a Release linked to this Feature.", result.Warnings[0].Message)
				published := members(t, raw)["warnings"].([]any)[0].(map[string]any)
				if c.names {
					require.Equal(t, []schema.FeatureWarningZone{eu, us}, result.Warnings[0].Zones)
				} else {
					require.NotContains(t, published, "zones", "absent, not empty and not null")
					require.NotContains(t, string(raw), `"eu"`)
				}
			})
		}
	})

	t.Run("BothWarningsOfArchiving_TheInstancesFirst", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		aLinkedFeature(t, "csv-export", map[string]entitlementKind{"seats": kindNumber})
		newGrantedInstance(t, map[string]anyBody{"seats": number(5)})
		release := newRelease(t, "v2-4-0", "2.4.0")
		linkRelease(t, "csv-export", "v2-4-0")
		zone(t, "eu", "EU", &release.ID)
		mark := markOutbox(t)

		result := archive(t, "csv-export")

		require.Equal(t, schema.Archived, result.Feature.Stage)
		require.Len(t, result.Warnings, 2)
		require.Equal(t, schema.WarningArchivedWithGrantedInstances, result.Warnings[0].Code)
		require.Equal(t, ptr.To(1), result.Warnings[0].InstanceCount)
		require.Equal(t, schema.WarningArchivedWithCarryingZones, result.Warnings[1].Code)
		require.Equal(t, ptr.To(1), result.Warnings[1].ZoneCount)
		require.Equal(t, []schema.FeatureWarningZone{eu}, result.Warnings[1].Zones)
		requireEvents(t, featureEventsSince(t, mark), events.FeatureStageChanged)
		requireRecordedNowhere(t, "csv-export", mark)
	})

	t.Run("OnlyAMoveToArchivedAsksTheQuestion", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		newFeature(t, minimal("csv-export"))
		release := newRelease(t, "v2-4-0", "2.4.0")
		linkRelease(t, "csv-export", "v2-4-0")
		zone(t, "eu", "EU", &release.ID)

		for _, stage := range []schema.Stage{schema.Alpha, schema.Beta, schema.GA, schema.Deprecated, schema.Planned} {
			require.Empty(t, moveTo(t, "csv-export", schema.FeatureStageChange{Stage: stage}).Warnings, stage)
		}
	})
}
