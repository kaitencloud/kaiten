package catalogue

import "github.com/kaitencloud/kaiten/api/internal/modules/features/schema"

// gaWithoutCarrier is GA_WITHOUT_CARRIER's sentence.
//
// It states the fact and gives no advice: once the move is made, step 1 has no
// way to name the Release afterwards (another move to GA is refused as
// AlreadyInStage), so "name the Release" could only send a person away and
// back again. Recording where a Feature is carried after the fact is step 3's.
const gaWithoutCarrier = "Nothing records where this Feature is carried: no change of its stage names the Release it came with."

// StageWarnings is the warning rule: what a change of stage to `to` notices
// without refusing it. No move is refused for a business reason; a warning
// is answered once, with the move, and recorded nowhere.
//
// GA_WITHOUT_CARRIER: the Feature moves to GA, this change names no Release
// (namesRelease), and no earlier STAGE entry of the Feature names one
// (namedBefore). Nothing then records where the Feature is carried. Later
// steps read the carried entries too.
//
// The answer is never nil, so warnings is always an array.
func StageWarnings(to schema.Stage, namesRelease, namedBefore bool) []schema.FeatureWarning {
	warnings := []schema.FeatureWarning{}
	if to == schema.GA && !namesRelease && !namedBefore {
		warnings = append(warnings, schema.FeatureWarning{Code: schema.WarningGAWithoutCarrier, Message: gaWithoutCarrier})
	}
	return warnings
}
