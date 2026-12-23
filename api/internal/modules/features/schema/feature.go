// Package schema is the Feature as the API reads and writes it, its history,
// and the payloads of its events.
//
// Every type that becomes a component of the contract is named Feature...:
// Huma names a component after the Go type alone and refuses two with one
// name, and bare Target, Warning or Stage would collide sooner or later.
package schema

import (
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/shared/nullable"
	shared "github.com/kaitencloud/kaiten/api/internal/shared/user"
)

// Stage is where a Feature stands in its lifecycle. The six are fixed, and
// no move between them is refused for a business reason.
type Stage string

const (
	Planned    Stage = "PLANNED"
	Alpha      Stage = "ALPHA"
	Beta       Stage = "BETA"
	GA         Stage = "GA"
	Deprecated Stage = "DEPRECATED"
	Archived   Stage = "ARCHIVED"
)

// Valid reports whether s is one of the six stages.
func (s Stage) Valid() bool {
	switch s {
	case Planned, Alpha, Beta, GA, Deprecated, Archived:
		return true
	}
	return false
}

// Feature is reused for create, full-replace update and reads, as Model is.
// Identity, stageSince, deletable and the timestamps are server-written; the
// slug must be written back unchanged, and so must the stage when it is sent.
//
// Stage is optional although every response carries it, for the reason
// License.lifecycleState is: one schema serves create, update and read, and
// OpenAPI can only make a member required on read alone by marking it
// readOnly, which stage is not, being writable on create.
type Feature struct {
	ID          uuid.UUID      `json:"id" readOnly:"true"`
	Slug        string         `json:"slug" minLength:"2" maxLength:"100" pattern:"^[a-z0-9][a-z0-9-]*[a-z0-9]$" example:"csv-export" doc:"Immutable identifier, unique in the organization. An update must send it unchanged (UpdateFeature.ImmutableSlug)."`
	Name        string         `json:"name" minLength:"1" maxLength:"100" example:"CSV export" doc:"The name a person recognises the Feature by"`
	Description *string        `json:"description,omitempty" maxLength:"2000" example:"Export any list of the console as a CSV file." doc:"What the Feature does. An update without it removes it."`
	Stage       Stage          `json:"stage,omitempty" enum:"PLANNED,ALPHA,BETA,GA,DEPRECATED,ARCHIVED" example:"BETA" doc:"Where the Feature stands in its lifecycle. Always present in responses. Optional on create, where any of the six stages is accepted and PLANNED applies when it is omitted. After that it changes only through changeFeatureStage, which records each move in the Feature's history; update accepts the stored stage and refuses any other (UpdateFeature.StageNotSettable)."`
	StageSince  time.Time      `json:"stageSince" readOnly:"true" doc:"When the Feature entered its stage: the date of the STAGE entry of its history that moved it there"`
	Target      *FeatureTarget `json:"target,omitempty" doc:"The stage the Feature aims at next, and when. Absent when none is set. An update without it removes the target; each change of target is recorded in the Feature's history (a TARGET entry). Reaching the stage does not clear it."`
	Tags        []string       `json:"tags" required:"false" nullable:"false" maxItems:"20" minLength:"1" maxLength:"50" pattern:"^[a-z0-9]+(-[a-z0-9]+)*$" example:"reporting" doc:"Flat labels: at most 20 as sent, duplicates included, each 1 to 50 lowercase letters and digits in words joined by single hyphens. The server then removes duplicates and sorts them. Always present in responses; an update without it empties the list."`
	Deletable   bool           `json:"deletable" readOnly:"true" doc:"Whether the Feature can be deleted: true while it has never left PLANNED. Once it has, it is archived instead, by changing its stage to ARCHIVED."`
	CreatedBy   shared.User    `json:"createdBy" readOnly:"true" doc:"Who created the Feature; a service account is a user"`
	CreatedAt   time.Time      `json:"createdAt" readOnly:"true"`
	UpdatedBy   shared.User    `json:"updatedBy" readOnly:"true" doc:"Who last changed the Feature: an update, or a change of its stage. The creator until then."`
	UpdatedAt   time.Time      `json:"updatedAt" readOnly:"true"`
}

// FeatureTarget is the stage a Feature aims at and the period it aims to
// reach it in: a period, never a day.
type FeatureTarget struct {
	Stage  Stage  `json:"stage" enum:"PLANNED,ALPHA,BETA,GA,DEPRECATED,ARCHIVED" example:"GA" doc:"The stage aimed at"`
	Period string `json:"period" pattern:"^[0-9]{4}(-Q[1-4]|-H[12]|-(0[1-9]|1[0-2]))?$" example:"2027-Q1" doc:"The period aimed at: a year (2027), a half (2027-H1), a quarter (2027-Q1, the usual) or a month (2027-03)"`
}

// FeatureStageChange is the body of changeFeatureStage.
type FeatureStageChange struct {
	Stage       Stage   `json:"stage" enum:"PLANNED,ALPHA,BETA,GA,DEPRECATED,ARCHIVED" example:"GA" doc:"The stage to move the Feature to: any stage but the one it is at (ChangeFeatureStage.AlreadyInStage)"`
	ReleaseSlug *string `json:"releaseSlug,omitempty" minLength:"2" maxLength:"100" pattern:"^[a-z0-9][a-z0-9-]*[a-z0-9]$" example:"v2-4-0" doc:"The Release the Feature came with, a Release of the organization (ChangeFeatureStage.ReleaseNotFound). The history entry keeps its slug and version, and the Release can still be deleted. Naming the Release records it in this entry alone: it is not recorded as a Release that carries the Feature, which linkFeatureToRelease does."`
	Note        *string `json:"note,omitempty" minLength:"1" maxLength:"500" example:"Opened to every customer after the beta." doc:"Why, in 1 to 500 characters, not blank (ChangeFeatureStage.InvalidNote)"`
}

// FeatureStageChangeResult is the answer of changeFeatureStage: the Feature
// after the move, and what the move noticed without refusing it.
type FeatureStageChangeResult struct {
	Feature  *Feature         `json:"feature" doc:"The Feature after the move"`
	Warnings []FeatureWarning `json:"warnings" nullable:"false" doc:"What the move noticed without refusing it; empty when nothing. Warnings are answered once and recorded nowhere."`
}

// Warning codes. The set is open: clients must tolerate a code they do not
// know, and later steps add codes and members.
const (
	// WarningGAWithoutCarrier: the Feature moved to GA, and neither this move
	// nor any earlier one names the Release it came with.
	WarningGAWithoutCarrier = "GA_WITHOUT_CARRIER"
	// WarningArchivedWithGrantedInstances: the Feature moved to ARCHIVED while
	// Instances are still granted an entitlement it is linked to.
	WarningArchivedWithGrantedInstances = "ARCHIVED_WITH_GRANTED_INSTANCES"
)

// FeatureWarning is something a change of stage noticed without refusing
// it. Members later steps add (the Zones) are optional, so the shape only
// grows.
type FeatureWarning struct {
	Code          string `json:"code" example:"GA_WITHOUT_CARRIER" doc:"What was noticed. An open set: clients must tolerate a code they do not know. GA_WITHOUT_CARRIER: the Feature moved to GA, and no change of its stage, this one or an earlier one, names the Release it came with (releaseSlug), so nothing records where it is carried. It is avoided by naming the Release with the move to GA; recording where a Feature is carried after the move arrives with a later step of the feature catalogue. ARCHIVED_WITH_GRANTED_INSTANCES: the Feature moved to ARCHIVED, and Instances of the organization are still granted an entitlement it is linked to (instanceCount says how many)."`
	Message       string `json:"message" example:"Nothing records where this Feature is carried: no change of its stage names the Release it came with." doc:"The same, as an English sentence"`
	InstanceCount *int   `json:"instanceCount,omitempty" minimum:"1" example:"12" doc:"With ARCHIVED_WITH_GRANTED_INSTANCES: how many Instances are granted at least one of the entitlements the Feature is linked to, each counted once. An Instance is granted a BOOLEAN entitlement that is true, a NUMBER one that leaves something to use (unlimited, a limit above zero, or a limit of zero with an overage allowed), or a CONFIG one that is set, by its licence, an add-on or an exception in force; its usage, its licence's term and its status are not read."`
}

// HistoryKind is the kind of fact a history entry records.
type HistoryKind string

// The kinds of history entries, as the database stores them. The contract
// published CARRIED before the database could store it, because adding a value
// to a response enum later would be a breaking change.
const (
	KindStage           HistoryKind = "STAGE"
	KindTarget          HistoryKind = "TARGET"
	KindFlagLink        HistoryKind = "FLAG_LINK"
	KindEntitlementLink HistoryKind = "ENTITLEMENT_LINK"
	KindCarried         HistoryKind = "CARRIED"
)

// FeatureHistoryEntry is one dated fact about a Feature: flat, with one
// optional member per kind, so that a kind added later adds a member rather
// than reshaping the entry.
type FeatureHistoryEntry struct {
	ID              uuid.UUID                   `json:"id"`
	Kind            HistoryKind                 `json:"kind" enum:"STAGE,TARGET,FLAG_LINK,ENTITLEMENT_LINK,CARRIED" doc:"What the entry records: STAGE a change of stage, with stage; TARGET a change of target, with target; FLAG_LINK a feature flag linked, unlinked, deleted while linked or given another role, with flagLink; ENTITLEMENT_LINK an entitlement linked, unlinked or deleted while linked, with entitlementLink; CARRIED a Release named as carrying the Feature, withdrawn, or deleted while it was named, with carried."`
	OccurredAt      time.Time                   `json:"occurredAt" doc:"When the change was made"`
	By              shared.User                 `json:"by" doc:"Who made the change"`
	Note            *string                     `json:"note,omitempty" doc:"The note given with a change of stage, when one was"`
	Stage           *FeatureStageMove           `json:"stage,omitempty" doc:"With kind STAGE: the move"`
	Target          *FeatureTargetMove          `json:"target,omitempty" doc:"With kind TARGET: the target before and after"`
	FlagLink        *FeatureFlagLinkMove        `json:"flagLink,omitempty" doc:"With kind FLAG_LINK: what happened to the link of a feature flag"`
	EntitlementLink *FeatureEntitlementLinkMove `json:"entitlementLink,omitempty" doc:"With kind ENTITLEMENT_LINK: what happened to the link of an entitlement"`
	Carried         *FeatureCarriedMove         `json:"carried,omitempty" doc:"With kind CARRIED: what happened, and the Release it happened with"`
}

// FeatureStageMove is what a STAGE entry records.
type FeatureStageMove struct {
	From    *Stage          `json:"from" enum:"PLANNED,ALPHA,BETA,GA,DEPRECATED,ARCHIVED" doc:"The stage the Feature left; null on the entry that created it"`
	To      Stage           `json:"to" enum:"PLANNED,ALPHA,BETA,GA,DEPRECATED,ARCHIVED" doc:"The stage the Feature moved to"`
	Release *FeatureRelease `json:"release,omitempty" doc:"The Release the Feature came with, when the change named one"`
}

// TransformSchema publishes from as null on the entry that created the
// Feature (§13.15).
func (FeatureStageMove) TransformSchema(_ huma.Registry, s *huma.Schema) *huma.Schema {
	return nullable.Pointers(s, FeatureStageMove{})
}

// FeatureTargetMove is what a TARGET entry records: from null is a target
// set, to null a target removed, both a target moved.
type FeatureTargetMove struct {
	From *FeatureTarget `json:"from" doc:"The target before; null when none was set"`
	To   *FeatureTarget `json:"to" doc:"The target after; null when it was removed"`
}

// TransformSchema publishes an absent side as null (§13.15).
func (FeatureTargetMove) TransformSchema(_ huma.Registry, s *huma.Schema) *huma.Schema {
	return nullable.Pointers(s, FeatureTargetMove{})
}

// FeatureRelease is a Release as the feature catalogue names it: in a STAGE
// entry, in a CARRIED entry and in the link of a Feature to a Release. An
// entry, and a link that has ended, keep a copy of its slug and version, so a
// Release can still be deleted: its id is null from then on.
type FeatureRelease struct {
	ID      *uuid.UUID `json:"id" doc:"The Release; null once it is deleted"`
	Slug    string     `json:"slug" example:"v2-4-0" doc:"The Release's slug. It cannot change, and is kept once the Release is deleted"`
	Version string     `json:"version" example:"2.4.0" doc:"The Release's version"`
}

// TransformSchema publishes the id of a deleted Release as null (§13.15).
func (FeatureRelease) TransformSchema(_ huma.Registry, s *huma.Schema) *huma.Schema {
	return nullable.Pointers(s, FeatureRelease{})
}

// FeatureUpdated is the payload of FEATURE_UPDATED: both sides of a change of
// name, description or tags, as MODEL_UPDATED carries them.
type FeatureUpdated struct {
	Before *Feature `json:"before" doc:"The Feature before the update"`
	After  *Feature `json:"after" doc:"The Feature after the update"`
}

// FeatureChanged is the payload of FEATURE_STAGE_CHANGED,
// FEATURE_TARGET_CHANGED, FEATURE_LINKED_FLAGS_CHANGED,
// FEATURE_LINKED_ENTITLEMENTS_CHANGED and FEATURE_CARRIED_CHANGED: the Feature
// after the change, and the history entry that records it.
type FeatureChanged struct {
	Feature *Feature             `json:"feature" doc:"The Feature after the change"`
	Entry   *FeatureHistoryEntry `json:"entry" doc:"The entry the change added to the Feature's history"`
}
