package schema

// OrganizationEvent wraps an organization.deleted payload.
type OrganizationEvent struct {
	Data OrganizationPayload `json:"data"`
}

// OrganizationPayload is trimmed to the field this delete-only module
// actually reads (ID, Clerk's own organization id) — the full Clerk
// organization payload carries far more (name, slug, metadata, image URLs)
// that only mattered to the create/update handlers JIT provisioning
// superseded. See package doc comment on event.go.
type OrganizationPayload struct {
	ID string `json:"id"`
}
