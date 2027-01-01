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
