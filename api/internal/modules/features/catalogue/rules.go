package catalogue

import (
	"fmt"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
)

// gaWithoutCarrier is GA_WITHOUT_CARRIER's sentence.
//
// It states the fact and gives no advice: what records where a Feature is
// carried is said by the contract, on the warning's code.
const gaWithoutCarrier = "Nothing records where this Feature is carried: no Release is named for it, and no change of its stage names the Release it came with."

// StageFacts is what a change of stage's warnings are worked out from, read
// by the use case under the Feature's lock before anything is written. Each
// member is only read for the move that asks for it, so the others stay at
// their zero value. ZonesReadable is the exception: it comes from the caller's
// scopes, not from a read, and is set for every move.
type StageFacts struct {
	// NamesRelease: this change names a Release.
	NamesRelease bool
	// NamedBefore: an earlier STAGE entry of the Feature names a Release.
	// Read for a move to GA that names none.
	NamedBefore bool
	// CarriedNow: a Release is named as carrying the Feature, by an entry that
	// has not ended. Read for a move to GA that names none.
	CarriedNow bool
	// GrantedInstances is the number of Instances granted at least one
	// entitlement the Feature is live-linked to. Read for a move to ARCHIVED.
	GrantedInstances int
	// CarryingZones are the organization's deployment zones whose current
	// Release is named as carrying the Feature, in the order the warning lists
	// them. Read for a move to ARCHIVED, whatever the caller may read.
	CarryingZones []schema.FeatureWarningZone
	// ZonesReadable: the caller may read deployment zones, so the warning names
	// them, rather than only counting them.
	ZonesReadable bool
}

// StageWarnings is the warning rule: what a change of stage to `to` notices
// without refusing it. No move is refused for a business reason; a warning
// is answered once, with the move, and recorded nowhere.
//
// GA_WITHOUT_CARRIER: the Feature moves to GA, this change names no Release
// (NamesRelease), no earlier STAGE entry of the Feature names one
// (NamedBefore), and no Release is named as carrying it (CarriedNow). Nothing
// then records where the Feature is carried.
//
// ARCHIVED_WITH_GRANTED_INSTANCES: the Feature moves to ARCHIVED while at
// least one Instance is granted an entitlement it is linked to
// (GrantedInstances). It carries that number.
//
// ARCHIVED_WITH_CARRYING_ZONES: the Feature moves to ARCHIVED while at least
// one deployment zone currently runs a Release named as carrying it
// (CarryingZones). It carries their number, and the zones themselves only to a
// caller that may read them (ZonesReadable). It comes after the one about the
// Instances.
//
// The answer is never nil, so warnings is always an array.
func StageWarnings(to schema.Stage, facts StageFacts) []schema.FeatureWarning {
	warnings := []schema.FeatureWarning{}
	if to == schema.GA && !facts.NamesRelease && !facts.NamedBefore && !facts.CarriedNow {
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
	if to == schema.Archived && len(facts.CarryingZones) > 0 {
		count := len(facts.CarryingZones)
		warning := schema.FeatureWarning{
			Code:      schema.WarningArchivedWithCarryingZones,
			Message:   archivedWithCarryingZones(count),
			ZoneCount: &count,
		}
		if facts.ZonesReadable {
			warning.Zones = facts.CarryingZones
		}
		warnings = append(warnings, warning)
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

// archivedWithCarryingZones is ARCHIVED_WITH_CARRYING_ZONES's sentence. Like
// the others, it states the fact and gives no advice.
func archivedWithCarryingZones(count int) string {
	if count == 1 {
		return "1 deployment zone currently runs a Release linked to this Feature."
	}
	return fmt.Sprintf("%d deployment zones currently run a Release linked to this Feature.", count)
}
