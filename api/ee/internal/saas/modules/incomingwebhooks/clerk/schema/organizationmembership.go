package schema

// OrganizationMembershipEvent wraps an organizationMembership.deleted payload.
type OrganizationMembershipEvent struct {
	Data OrganizationMembershipPayload `json:"data"`
}

// OrganizationMembershipPayload is trimmed to the fields this delete-only
// module actually reads — see OrganizationPayload's doc comment for why.
type OrganizationMembershipPayload struct {
	Organization struct {
		ID string `json:"id"`
	} `json:"organization"`
	PublicUserData struct {
		UserID string `json:"user_id"`
	} `json:"public_user_data"`
}
