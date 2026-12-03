// Package beta names what Kaiten's own betas are made of on the KbK: the stage a
// platform flag carries in its metadata, and the three lists an organization's
// tracked instance carries in its metadata. A beta is a feature flag; its slug is
// what the lists hold.
//
// The KbK bootstrap writes the stage onto the flags it creates
// (internal/modules/kbkbootstrap), and the beta-features route moves a slug
// between the customer's two lists (internal/modules/betafeatures). Both read the
// names from here so that they cannot drift apart.
package beta

// StageMetadataKey is the flag metadata key that carries a beta's release
// stage, next to fallback_value. The stage says who holds the switch. A flag
// with no stage is not a beta.
const StageMetadataKey = "stage"

// The release stages a beta flag may carry.
const (
	// PrivateBeta is a beta Kaiten opens one invited organization at a time,
	// through AccessMetadataKey. The customer holds no switch.
	PrivateBeta = "private_beta"
	// PublicBeta is a beta any organization may opt into.
	PublicBeta = "public_beta"
	// OpenBeta is a beta every organization has unless it opts out.
	OpenBeta = "open_beta"
)

// CustomerToggles reports whether a beta at stage is one the customer turns on
// or off for itself. Only a public or an open beta is: a private beta, an
// unknown stage and no stage at all are not.
func CustomerToggles(stage string) bool {
	return stage == PublicBeta || stage == OpenBeta
}

// The tracked instance's metadata lists, each holding beta flag slugs.
const (
	// AccessMetadataKey lists the betas Kaiten let the organization into.
	// Kaiten writes it, never the customer.
	AccessMetadataKey = "betaAccess"
	// OptInMetadataKey lists the betas the organization turned on.
	OptInMetadataKey = "betaOptIn"
	// OptOutMetadataKey lists the betas the organization turned off.
	OptOutMetadataKey = "betaOptOut"
)
