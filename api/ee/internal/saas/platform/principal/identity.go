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
}

// HasScope uses Core's scope semantics on the request's resolved grants.
func (p *Principal) HasScope(required string) bool {
	return scope.HasScope(p.Scopes, required)
}
