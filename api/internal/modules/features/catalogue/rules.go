package catalogue

import "github.com/kaitencloud/kaiten/api/internal/modules/features/schema"

// gaWithoutCarrier is GA_WITHOUT_CARRIER's sentence.
const gaWithoutCarrier = "Nothing records where this Feature is carried. Name the Release it came with when you change its stage."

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
