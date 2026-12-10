// Package schema holds the inbound Clerk webhook event types this module
// handles, ported from kaiten's former internal/modules/webhooks/clerk/schema.
//
// Trimmed to delete-only: kaiten's own Clerk webhook module used to handle
// all 8 Clerk event types (create/update/delete for organizations, users,
// and memberships) — JIT provisioning now supersedes create/update
// entirely (a new organization/user/membership materializes itself on
// first authenticated request, deterministically, from the JWT claims —
// see api/pkg/externalid), so only the 3 delete events still need a
// handler here. Unlike the original, UnmarshalJSON does NOT error on an
// event type it doesn't recognize — Clerk keeps sending create/update
// events regardless of whether anything here acts on them, and erroring
// would make Svix retry those deliveries forever. See receiveevent, which
// treats an unhandled-but-parseable type as a no-op, not a failure.
package schema

import "encoding/json"

type Type string

const (
	OrganizationDeletedType           Type = "organization.deleted"
	UserDeletedType                   Type = "user.deleted"
	OrganizationMembershipDeletedType Type = "organizationMembership.deleted"
)

type Event struct {
	Object    string `json:"object"`
	Timestamp int64  `json:"timestamp"`
	Type      string `json:"type"`
	Data      any    `json:"data"`
}

func (e *Event) UnmarshalJSON(data []byte) error {
	var rawEvent struct {
		Type string `json:"type"`
	}
	if err := json.Unmarshal(data, &rawEvent); err != nil {
		return err
	}

	e.Type = rawEvent.Type

	switch Type(rawEvent.Type) {
	case OrganizationDeletedType:
		var evt OrganizationDeleted
		if err := json.Unmarshal(data, &evt); err != nil {
			return err
		}
		e.Data = evt.Data
	case UserDeletedType:
		var evt UserDeleted
		if err := json.Unmarshal(data, &evt); err != nil {
			return err
		}
		e.Data = evt.Data
	case OrganizationMembershipDeletedType:
		var evt OrganizationMembershipDeleted
		if err := json.Unmarshal(data, &evt); err != nil {
			return err
		}
		e.Data = evt.Data
	default:
		// Unrecognized/unhandled type: Type is set, Data stays nil. Not an
		// error — see the package doc comment.
	}

	return nil
}

type OrganizationDeleted struct {
	OrganizationEvent
}
type UserDeleted struct {
	UserEvent
}
type OrganizationMembershipDeleted struct {
	OrganizationMembershipEvent
}
