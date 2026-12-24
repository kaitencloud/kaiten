package schema

import (
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/shared/nullable"
	shared "github.com/kaitencloud/kaiten/api/internal/shared/user"
)

// FeatureFlagRole is how a Feature uses a feature flag. It is optional, and
// it is not checked against the type of the flag when it is set.
type FeatureFlagRole string

const (
	RoleGating     FeatureFlagRole = "GATING"
	RoleRollout    FeatureFlagRole = "ROLLOUT"
	RoleABTest     FeatureFlagRole = "AB_TEST"
	RoleKillSwitch FeatureFlagRole = "KILL_SWITCH"
)

// Valid reports whether r is one of the four roles.
func (r FeatureFlagRole) Valid() bool {
	switch r {
	case RoleGating, RoleRollout, RoleABTest, RoleKillSwitch:
		return true
	}
	return false
}

// FeatureLinkAction is what happened to a link, as a history entry records it
// and as a link says how it ended.
type FeatureLinkAction string

const (
	LinkLinked      FeatureLinkAction = "LINKED"
	LinkUnlinked    FeatureLinkAction = "UNLINKED"
	LinkDeleted     FeatureLinkAction = "DELETED"
	LinkRoleChanged FeatureLinkAction = "ROLE_CHANGED"
)

// FeatureFlagLinkChange is the body of linkFeatureToFlag: the link as it
// should be. Without a role the link has none, which removes the one it had.
type FeatureFlagLinkChange struct {
	Role *FeatureFlagRole `json:"role,omitempty" enum:"GATING,ROLLOUT,AB_TEST,KILL_SWITCH" example:"GATING" doc:"How the Feature uses the flag: GATING, ROLLOUT, AB_TEST or KILL_SWITCH (LinkFeatureToFlag.InvalidRole). Optional, and not checked against the flag's type. Leaving it out sets the link without a role: it removes the one the link had."`
}

// FeatureLinkedFlag is the flag of a link. While the link is live it is read
// from the flag, so a renamed flag shows its new slug and name; once the link
// has ended, the slug and the name are the copy the link kept, and the type
// is not known any more.
type FeatureLinkedFlag struct {
	ID   *uuid.UUID `json:"id" doc:"The flag; null once it is deleted"`
	Slug string     `json:"slug" example:"new-dashboard" doc:"The flag's slug: its current one while the link is live, the one it had when the link ended after that"`
	Name string     `json:"name" example:"New dashboard" doc:"The flag's name, as the slug is"`
	Type *string    `json:"type" enum:"boolean,string,number,object" example:"boolean" doc:"The flag's type; null once the link has ended"`
}

// TransformSchema publishes the id of a deleted flag and the type of an
// ended link as null.
func (FeatureLinkedFlag) TransformSchema(_ huma.Registry, s *huma.Schema) *huma.Schema {
	return nullable.Pointers(s, FeatureLinkedFlag{})
}

// FeatureFlagLink is the link of a Feature to a feature flag, with its own
// dates: when it was made, and when and how it ended. An ended link is kept.
type FeatureFlagLink struct {
	ID       uuid.UUID          `json:"id"`
	Flag     FeatureLinkedFlag  `json:"flag"`
	Role     *FeatureFlagRole   `json:"role" enum:"GATING,ROLLOUT,AB_TEST,KILL_SWITCH" doc:"How the Feature uses the flag; null when it has no role"`
	LinkedAt time.Time          `json:"linkedAt" doc:"When the link was made"`
	LinkedBy shared.User        `json:"linkedBy" doc:"Who made it"`
	EndedAt  *time.Time         `json:"endedAt" doc:"When the link ended; null while it is live"`
	EndedBy  *shared.User       `json:"endedBy" doc:"Who ended it; null while it is live"`
	EndedAs  *FeatureLinkAction `json:"endedAs" enum:"UNLINKED,DELETED" doc:"How it ended: UNLINKED by a person, DELETED by the deletion of the flag; null while it is live"`
}

// TransformSchema publishes a live link's absent members as null.
func (FeatureFlagLink) TransformSchema(_ huma.Registry, s *huma.Schema) *huma.Schema {
	return nullable.Pointers(s, FeatureFlagLink{})
}

// FeatureHistoryFlag is a flag as a history entry names it: by what it was called
// when the fact happened, which outlives it.
type FeatureHistoryFlag struct {
	ID   *uuid.UUID `json:"id" doc:"The flag; null once it is deleted"`
	Slug string     `json:"slug" example:"new-dashboard" doc:"The flag's slug when the fact happened"`
	Name string     `json:"name" example:"New dashboard" doc:"The flag's name when the fact happened"`
}

// TransformSchema publishes the id of a deleted flag as null.
func (FeatureHistoryFlag) TransformSchema(_ huma.Registry, s *huma.Schema) *huma.Schema {
	return nullable.Pointers(s, FeatureHistoryFlag{})
}

// FeatureFlagLinkMove is what a FLAG_LINK entry records.
type FeatureFlagLinkMove struct {
	Action   FeatureLinkAction  `json:"action" enum:"LINKED,UNLINKED,DELETED,ROLE_CHANGED" doc:"What happened: LINKED, UNLINKED by a person, DELETED when the flag was deleted while linked, or ROLE_CHANGED"`
	Flag     FeatureHistoryFlag `json:"flag" doc:"The flag"`
	Role     *FeatureFlagRole   `json:"role" enum:"GATING,ROLLOUT,AB_TEST,KILL_SWITCH" doc:"The link's role after the fact; for UNLINKED and DELETED, the role the link had. Null when the link has none."`
	FromRole *FeatureFlagRole   `json:"fromRole" enum:"GATING,ROLLOUT,AB_TEST,KILL_SWITCH" doc:"The role before, on a ROLE_CHANGED that started from a role. Null on every other entry, and when the link had none."`
}

// TransformSchema publishes role and fromRole as null when absent.
func (FeatureFlagLinkMove) TransformSchema(_ huma.Registry, s *huma.Schema) *huma.Schema {
	return nullable.Pointers(s, FeatureFlagLinkMove{})
}

// FeatureLinkedEntitlement is the entitlement of a link. While the link is
// live it is read from the entitlement, so a renamed entitlement shows its
// new name; once the link has ended, the slug and the name are the copy the
// link kept, and the type is not known any more.
type FeatureLinkedEntitlement struct {
	ID   *uuid.UUID `json:"id" doc:"The entitlement; null once it is deleted"`
	Slug string     `json:"slug" example:"seats" doc:"The entitlement's slug. It cannot change, so it is the one the link was made with"`
	Name string     `json:"name" example:"Seats" doc:"The entitlement's name: its current one while the link is live, the one it had when the link ended after that"`
	Type *string    `json:"type" enum:"BOOLEAN,NUMBER,CONFIG,NUMBER_AI_CREDIT" example:"NUMBER" doc:"The entitlement's type; null once the link has ended"`
}

// TransformSchema publishes the id of a deleted entitlement and the type of
// an ended link as null.
func (FeatureLinkedEntitlement) TransformSchema(_ huma.Registry, s *huma.Schema) *huma.Schema {
	return nullable.Pointers(s, FeatureLinkedEntitlement{})
}

// FeatureEntitlementLink is the link of a Feature to an entitlement, with its
// own dates: when it was made, and when and how it ended. An ended link is
// kept. An entitlement can be linked to several Features, and has no role.
type FeatureEntitlementLink struct {
	ID          uuid.UUID                `json:"id"`
	Entitlement FeatureLinkedEntitlement `json:"entitlement"`
	LinkedAt    time.Time                `json:"linkedAt" doc:"When the link was made"`
	LinkedBy    shared.User              `json:"linkedBy" doc:"Who made it"`
	EndedAt     *time.Time               `json:"endedAt" doc:"When the link ended; null while it is live"`
	EndedBy     *shared.User             `json:"endedBy" doc:"Who ended it; null while it is live"`
	EndedAs     *FeatureLinkAction       `json:"endedAs" enum:"UNLINKED,DELETED" doc:"How it ended: UNLINKED by a person, DELETED by the deletion of the entitlement; null while it is live"`
}

// TransformSchema publishes a live link's absent members as null.
func (FeatureEntitlementLink) TransformSchema(_ huma.Registry, s *huma.Schema) *huma.Schema {
	return nullable.Pointers(s, FeatureEntitlementLink{})
}

// FeatureHistoryEntitlement is an entitlement as a history entry names it: by
// what it was called when the fact happened, which outlives it.
type FeatureHistoryEntitlement struct {
	ID   *uuid.UUID `json:"id" doc:"The entitlement; null once it is deleted"`
	Slug string     `json:"slug" example:"seats" doc:"The entitlement's slug"`
	Name string     `json:"name" example:"Seats" doc:"The entitlement's name when the fact happened"`
}

// TransformSchema publishes the id of a deleted entitlement as null.
func (FeatureHistoryEntitlement) TransformSchema(_ huma.Registry, s *huma.Schema) *huma.Schema {
	return nullable.Pointers(s, FeatureHistoryEntitlement{})
}

// FeatureEntitlementLinkMove is what an ENTITLEMENT_LINK entry records.
type FeatureEntitlementLinkMove struct {
	Action      FeatureLinkAction         `json:"action" enum:"LINKED,UNLINKED,DELETED" doc:"What happened: LINKED, UNLINKED by a person, or DELETED when the entitlement was deleted while linked"`
	Entitlement FeatureHistoryEntitlement `json:"entitlement" doc:"The entitlement"`
}

// FeatureReleaseLink is the link of a Feature to a Release named as carrying
// it, with its own dates: when the Release was named, and when and how that
// ended. An ended link is kept. While it is live the Release's slug and version
// are read from the Release; once it has ended they are the copy the link kept.
// A Release can be named for several Features.
type FeatureReleaseLink struct {
	ID       uuid.UUID          `json:"id"`
	Release  FeatureRelease     `json:"release"`
	LinkedAt time.Time          `json:"linkedAt" doc:"When the Release was named"`
	LinkedBy shared.User        `json:"linkedBy" doc:"Who named it"`
	EndedAt  *time.Time         `json:"endedAt" doc:"When the link ended; null while it is live"`
	EndedBy  *shared.User       `json:"endedBy" doc:"Who ended it; null while it is live"`
	EndedAs  *FeatureLinkAction `json:"endedAs" enum:"UNLINKED,DELETED" doc:"How it ended: UNLINKED by a person, DELETED by the deletion of the Release; null while it is live"`
}

// TransformSchema publishes a live link's absent members as null.
func (FeatureReleaseLink) TransformSchema(_ huma.Registry, s *huma.Schema) *huma.Schema {
	return nullable.Pointers(s, FeatureReleaseLink{})
}

// FeatureCarriedMove is what a CARRIED entry records. The Release is optional
// so that the shape can also speak of another thing a Feature is carried by;
// the actions are the three a link has, and no more: a link is never changed
// in place.
type FeatureCarriedMove struct {
	Action  FeatureLinkAction `json:"action" enum:"LINKED,UNLINKED,DELETED" doc:"What happened: LINKED, UNLINKED by a person, or DELETED when the Release was deleted while linked"`
	Release *FeatureRelease   `json:"release,omitempty" doc:"The Release the entry is about; absent when the entry is about something else a Feature is carried by"`
}
