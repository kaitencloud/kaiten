package principal

import "github.com/kaitencloud/kaiten/api/pkg/scope"

// Principal carries the identity and current stored grants resolved by Core for
// this request. SaaS owns neither user provisioning nor authorization storage.
// Direct Svix operations use these grants, never provider JWT scopes.
type Principal struct {
	// Token is the caller credential forwarded unchanged to Core, never serialized.
	Token string `json:"-"`

	ExternalOrganizationID string   `json:"external_organization_id"`
	Subject                string   `json:"subject"`
	Scopes                 []string `json:"scopes,omitempty"`

	// Email is the address the identity provider signed the person's session
	// for. It is empty for a machine credential, and where the caller was
	// resolved over HTTP, whose answer does not carry it.
	Email string `json:"-"`
}

// HasScope uses Core's scope semantics on the request's resolved grants.
func (p *Principal) HasScope(required string) bool {
	return scope.HasScope(p.Scopes, required)
}
