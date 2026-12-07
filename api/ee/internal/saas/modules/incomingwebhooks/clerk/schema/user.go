package schema

// UserEvent wraps a user.deleted payload.
type UserEvent struct {
	Data UserPayload `json:"data"`
}

// UserPayload is trimmed to the field this delete-only module actually
// reads — see OrganizationPayload's doc comment for why.
type UserPayload struct {
	ID string `json:"id"`
}
