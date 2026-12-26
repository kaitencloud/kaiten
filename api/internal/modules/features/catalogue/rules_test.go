package catalogue

import (
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
)

func TestAMoveToGAWithNothingRecordingACarrierWarns(t *testing.T) {
	warnings := StageWarnings(schema.GA, false, false)
	require.Len(t, warnings, 1)
	require.Equal(t, schema.WarningGAWithoutCarrier, warnings[0].Code)
	require.NotEmpty(t, warnings[0].Message)
}

func TestAReleaseNamedNowOrBeforeSilencesTheGAWarning(t *testing.T) {
	require.Empty(t, StageWarnings(schema.GA, true, false), "named on this change")
	require.Empty(t, StageWarnings(schema.GA, false, true), "named on an earlier change")
	require.Empty(t, StageWarnings(schema.GA, true, true))
}

func TestOnlyAMoveToGAWarns(t *testing.T) {
	for _, stage := range []schema.Stage{schema.Planned, schema.Alpha, schema.Beta, schema.Deprecated, schema.Archived} {
		require.Empty(t, StageWarnings(stage, false, false), stage)
	}
}

// warnings is always an array in the answer, never null.
func TestStageWarningsIsNeverNil(t *testing.T) {
	require.NotNil(t, StageWarnings(schema.Beta, false, false))
}
