package catalogue

import (
	"fmt"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
)

// gaWithoutCarrier is GA_WITHOUT_CARRIER's sentence.
//
// It states the fact and gives no advice: once the move is made, step 1 has no
// way to name the Release afterwards (another move to GA is refused as
// AlreadyInStage), so "name the Release" could only send a person away and
// back again. Recording where a Feature is carried after the fact is step 3's.
const gaWithoutCarrier = "Nothing records where this Feature is carried: no change of its stage names the Release it came with."

// StageFacts is what a change of stage's warnings are worked out from, read
// by the use case under the Feature's lock before anything is written. Each
// member is only read for the move that asks for it, so the others stay at
// their zero value.
type StageFacts struct {
	// NamesRelease: this change names a Release.
	NamesRelease bool
	// NamedBefore: an earlier STAGE entry of the Feature names a Release.
	// Read for a move to GA that names none.
	NamedBefore bool
	// GrantedInstances is the number of Instances granted at least one
	// entitlement the Feature is live-linked to. Read for a move to ARCHIVED.
	GrantedInstances int
}

// StageWarnings is the warning rule: what a change of stage to `to` notices
// without refusing it. No move is refused for a business reason; a warning
// is answered once, with the move, and recorded nowhere.
//
// GA_WITHOUT_CARRIER: the Feature moves to GA, this change names no Release
// (NamesRelease), and no earlier STAGE entry of the Feature names one
// (NamedBefore). Nothing then records where the Feature is carried. Later
// steps read the carried entries too.
//
// ARCHIVED_WITH_GRANTED_INSTANCES: the Feature moves to ARCHIVED while at
// least one Instance is granted an entitlement it is linked to
// (GrantedInstances). It carries that number.
//
// The answer is never nil, so warnings is always an array.
func StageWarnings(to schema.Stage, facts StageFacts) []schema.FeatureWarning {
	warnings := []schema.FeatureWarning{}
	if to == schema.GA && !facts.NamesRelease && !facts.NamedBefore {
		warnings = append(warnings, schema.FeatureWarning{Code: schema.WarningGAWithoutCarrier, Message: gaWithoutCarrier})
	}
	if to == schema.Archived && facts.GrantedInstances > 0 {
		count := facts.GrantedInstances
		warnings = append(warnings, schema.FeatureWarning{
			Code:          schema.WarningArchivedWithGrantedInstances,
			Message:       archivedWithGrantedInstances(count),
			InstanceCount: &count,
		})
	}
	return warnings
}

// archivedWithGrantedInstances is ARCHIVED_WITH_GRANTED_INSTANCES's sentence.
// Like the first, it states the fact and gives no advice.
func archivedWithGrantedInstances(count int) string {
	if count == 1 {
		return "1 Instance is still granted an entitlement this Feature is linked to."
	}
	return fmt.Sprintf("%d Instances are still granted an entitlement this Feature is linked to.", count)
}
