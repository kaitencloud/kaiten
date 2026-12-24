package onboarding

import "time"

// user represents the user info embedded in the instance.
type user struct {
	ID    string `json:"id,omitempty"`
	Email string `json:"email,omitempty"`
	Name  string `json:"name,omitempty"`
}

// instance represents a Kaiten instance as received in the webhook payload.
type instance struct {
	ID                 string         `json:"id"`
	Slug               string         `json:"slug,omitempty"`
	CreatedBy          user           `json:"createdBy"`
	CreatedAt          time.Time      `json:"createdAt"`
	UpdatedBy          user           `json:"updatedBy"`
	UpdatedAt          time.Time      `json:"updatedAt"`
	DeletedAt          *time.Time     `json:"deletedAt,omitempty"`
	Name               string         `json:"name"`
	Description        string         `json:"description"`
	CustomerID         string         `json:"customerId"`
	CustomerSlug       string         `json:"customerSlug"`
	LicenseID          string         `json:"licenseId"`
	LicenseSlug        string         `json:"licenseSlug"`
	DeploymentZoneID   *string        `json:"deploymentZoneId,omitempty"`
	DeploymentZoneSlug string         `json:"deploymentZoneSlug,omitempty"`
	StartLicenseDate   time.Time      `json:"startLicenseDate"`
	EndLicenseDate     time.Time      `json:"endLicenseDate"`
	Platform           map[string]any `json:"platform"`

	// Metadata is the instance's own operator-supplied metadata. Two keys
	// are read here: "owner" (an email made org:admin -- added as a member if it
	// already has a Clerk account, invited otherwise; see ensureOwnerAdmin) and "demo"
	// (a bool marking this instance as a customer's throwaway sandbox --
	// see isSandbox). A sandbox its customer asked for carries two more, see
	// demo.go. There is deliberately no zone-level equivalent: a
	// customer's sandbox and their real instance share a deployment zone.
	Metadata map[string]any `json:"metadata,omitempty"`
}

// webhookPayload represents the Svix message payload structure.
type webhookPayload struct {
	Name    string            `json:"name"`
	Type    string            `json:"type"`
	Data    instance          `json:"data"`
	Headers map[string]string `json:"headers,omitempty"`
}
