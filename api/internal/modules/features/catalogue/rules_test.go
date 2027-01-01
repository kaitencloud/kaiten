package catalogue

import (
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
)

func TestAMoveToGAWithNothingRecordingACarrierWarns(t *testing.T) {
	warnings := StageWarnings(schema.GA, StageFacts{})
	require.Len(t, warnings, 1)
	require.Equal(t, schema.WarningGAWithoutCarrier, warnings[0].Code)
	require.NotEmpty(t, warnings[0].Message)
	require.Nil(t, warnings[0].InstanceCount, "the first warning carries no count")
}

func TestAReleaseNamedNowOrBeforeSilencesTheGAWarning(t *testing.T) {
	require.Empty(t, StageWarnings(schema.GA, StageFacts{NamesRelease: true}), "named on this change")
	require.Empty(t, StageWarnings(schema.GA, StageFacts{NamedBefore: true}), "named on an earlier change")
	require.Empty(t, StageWarnings(schema.GA, StageFacts{NamesRelease: true, NamedBefore: true}))
}

func TestOnlyAMoveToGAWarnsAboutItsCarrier(t *testing.T) {
	for _, stage := range []schema.Stage{schema.Planned, schema.Alpha, schema.Beta, schema.Deprecated, schema.Archived} {
		require.Empty(t, StageWarnings(stage, StageFacts{}), stage)
	}
}

func TestAMoveToArchivedWithGrantedInstancesWarnsWithTheirNumber(t *testing.T) {
	warnings := StageWarnings(schema.Archived, StageFacts{GrantedInstances: 3})
	require.Len(t, warnings, 1)
	require.Equal(t, schema.WarningArchivedWithGrantedInstances, warnings[0].Code)
	require.NotNil(t, warnings[0].InstanceCount)
	require.Equal(t, 3, *warnings[0].InstanceCount)
	require.Equal(t, "3 Instances are still granted an entitlement this Feature is linked to.", warnings[0].Message)
}

func TestTheArchivedWarningSpeaksOfOneInstanceInTheSingular(t *testing.T) {
	warnings := StageWarnings(schema.Archived, StageFacts{GrantedInstances: 1})
	require.Len(t, warnings, 1)
	require.Equal(t, 1, *warnings[0].InstanceCount)
	require.Equal(t, "1 Instance is still granted an entitlement this Feature is linked to.", warnings[0].Message)
}

func TestAMoveToArchivedWithNoGrantedInstanceDoesNotWarn(t *testing.T) {
	require.Empty(t, StageWarnings(schema.Archived, StageFacts{}))
}

// The count is only read for a move to ARCHIVED, and the other stages never
// answer this warning, whatever the facts say.
func TestOnlyAMoveToArchivedWarnsAboutGrantedInstances(t *testing.T) {
	for _, stage := range []schema.Stage{schema.Planned, schema.Alpha, schema.Beta, schema.GA, schema.Deprecated} {
		for _, warning := range StageWarnings(stage, StageFacts{NamesRelease: true, GrantedInstances: 5}) {
			require.NotEqual(t, schema.WarningArchivedWithGrantedInstances, warning.Code, stage)
		}
	}
}

// A move to ARCHIVED names no Release and is not a move to GA: the first
// warning is not raised by the facts of the second.
func TestTheTwoWarningsDoNotAnswerTheSameMove(t *testing.T) {
	warnings := StageWarnings(schema.Archived, StageFacts{GrantedInstances: 2})
	for _, warning := range warnings {
		require.NotEqual(t, schema.WarningGAWithoutCarrier, warning.Code)
	}
}

// warnings is always an array in the answer, never null.
func TestStageWarningsIsNeverNil(t *testing.T) {
	require.NotNil(t, StageWarnings(schema.Beta, StageFacts{}))
	require.NotNil(t, StageWarnings(schema.Archived, StageFacts{}))
}

// A Release named as carrying the Feature records where it is carried, so the
// first warning has nothing to say, whether or not a change of stage ever named
// one.
func TestAReleaseNamedAsCarryingTheFeatureSilencesTheGAWarning(t *testing.T) {
	require.Empty(t, StageWarnings(schema.GA, StageFacts{CarriedNow: true}))
	require.Empty(t, StageWarnings(schema.GA, StageFacts{CarriedNow: true, NamedBefore: true}))
	require.Equal(t, "Nothing records where this Feature is carried: no Release is named for it, and no change of its stage names the Release it came with.",
		StageWarnings(schema.GA, StageFacts{})[0].Message)
}

// carryingZones are n zones, as the read of a move to ARCHIVED answers them.
func carryingZones(n int) []schema.FeatureWarningZone {
	zones := []schema.FeatureWarningZone{{Slug: "eu", Name: "EU"}, {Slug: "us", Name: "US"}, {Slug: "asia", Name: "Asia"}}
	return zones[:n]
}

func TestAMoveToArchivedWithCarryingZonesWarnsWithTheirNumberAndTheirNames(t *testing.T) {
	warnings := StageWarnings(schema.Archived, StageFacts{CarryingZones: carryingZones(3), ZonesReadable: true})

	require.Len(t, warnings, 1)
	require.Equal(t, schema.WarningArchivedWithCarryingZones, warnings[0].Code)
	require.Equal(t, "3 deployment zones currently run a Release linked to this Feature.", warnings[0].Message)
	require.NotNil(t, warnings[0].ZoneCount)
	require.Equal(t, 3, *warnings[0].ZoneCount)
	require.Equal(t, carryingZones(3), warnings[0].Zones, "all of them, in the order they were read")
	require.Nil(t, warnings[0].InstanceCount)
}

func TestTheCarryingZonesWarningSpeaksOfOneZoneInTheSingular(t *testing.T) {
	warnings := StageWarnings(schema.Archived, StageFacts{CarryingZones: carryingZones(1), ZonesReadable: true})

	require.Len(t, warnings, 1)
	require.Equal(t, 1, *warnings[0].ZoneCount)
	require.Equal(t, "1 deployment zone currently runs a Release linked to this Feature.", warnings[0].Message)
}

func TestACallerThatCannotReadZonesGetsTheirNumberAlone(t *testing.T) {
	warnings := StageWarnings(schema.Archived, StageFacts{CarryingZones: carryingZones(2)})

	require.Len(t, warnings, 1)
	require.Nil(t, warnings[0].Zones)
	require.Equal(t, 2, *warnings[0].ZoneCount, "the number is said to everyone")
	require.Equal(t, "2 deployment zones currently run a Release linked to this Feature.", warnings[0].Message)
}

func TestAMoveToArchivedWithNoCarryingZoneDoesNotWarn(t *testing.T) {
	require.Empty(t, StageWarnings(schema.Archived, StageFacts{ZonesReadable: true}))
	require.Empty(t, StageWarnings(schema.Archived, StageFacts{CarryingZones: []schema.FeatureWarningZone{}, ZonesReadable: true}))
}

func TestOnlyAMoveToArchivedWarnsAboutCarryingZones(t *testing.T) {
	for _, stage := range []schema.Stage{schema.Planned, schema.Alpha, schema.Beta, schema.GA, schema.Deprecated} {
		for _, warning := range StageWarnings(stage, StageFacts{CarryingZones: carryingZones(2), ZonesReadable: true}) {
			require.NotEqual(t, schema.WarningArchivedWithCarryingZones, warning.Code, stage)
		}
	}
}

func TestTheWarningAboutInstancesComesBeforeTheOneAboutZones(t *testing.T) {
	warnings := StageWarnings(schema.Archived, StageFacts{GrantedInstances: 2, CarryingZones: carryingZones(1)})

	require.Len(t, warnings, 2)
	require.Equal(t, schema.WarningArchivedWithGrantedInstances, warnings[0].Code)
	require.Equal(t, schema.WarningArchivedWithCarryingZones, warnings[1].Code)
	require.Nil(t, warnings[0].ZoneCount)
	require.Nil(t, warnings[1].InstanceCount)
}
