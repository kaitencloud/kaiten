package legacyadmin

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/commands/legacyadmin/kbkprovisioning"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/kbkbootstrap"
)

// issuedTokenSpecs is the set two commands agree on -- kbk-bootstrap mints it,
// rotate-issued-tokens replaces it -- and nothing else in this module asserts
// what is in it. kbkprovisioning's own tests cover what EnsureToken does with a
// spec; this covers which specs exist, which is the half that decides whether a
// fleet gets a credential at all.
//
// A missing fleet here does not fail anything at install time: the fleet's
// reporter keeps presenting whatever it already holds until that stops working,
// and then answers 503 for every metered create. So the assertion is per fleet,
// by slug, against the inventory under test rather than against a count.
//
// The inventory is a fixture now that fleets are declared per installation in
// chart values. What is asserted is unchanged and is a fact about this code:
// whatever set is configured, issuedTokenSpecs covers it exactly.
func TestEveryFleetGetsItsOwnReportingCredential(t *testing.T) {
	t.Parallel()

	zones := fixtureFleets()
	specs := issuedTokenSpecs(zones)

	byKey := make(map[string]kbkprovisioning.TokenSpec, len(specs))
	for _, spec := range specs {
		require.NotContains(t, byKey, spec.Key,
			"two credentials share the store key %q, so the second overwrites the first", spec.Key)
		byKey[spec.Key] = spec
	}

	require.NotEmpty(t, zones, "the fixture declares no fleet, so this asserts nothing")

	for _, zone := range zones {
		spec, ok := byKey[kbkprovisioning.ZoneToken(zone.Slug, zone.CustomerSessions).Key]
		require.True(t, ok,
			"fleet %q is configured by Configure and issued no reporting credential", zone.Slug)

		// The scopes are the fleet contract: report usage against its own
		// instances, and read the flags it evaluates. Widening them here would
		// hand every standalone installation a credential that can read the
		// whole deployment.
		want := kbkprovisioning.ZoneTokenScopes
		if zone.CustomerSessions {
			// The one widening: a console serving Plan & usage mints its
			// organizations' KbK customer sessions with this credential.
			want = append(append([]string(nil), want...), kbkprovisioning.CustomerSessionsScope)
		}
		assert.Equal(t, want, spec.Scopes, "fleet %q", zone.Slug)
		assert.Equal(t, kbkprovisioning.ProbeFeatureFlags, spec.Probe, "fleet %q", zone.Slug)
	}

	// saas-api's two, which are consumers of the deployment rather than fleets
	// -- and are separate credentials on purpose, in opposite directions, so a
	// leak of either is a leak of one capability.
	require.Contains(t, byKey, saasAPITokenKey)
	assert.Equal(t, kbkprovisioning.SaaSAPITokenScopes, byKey[saasAPITokenKey].Scopes)
	assert.Equal(t, kbkprovisioning.ProbeInstances, byKey[saasAPITokenKey].Probe)

	require.Contains(t, byKey, saasAPIOnboardingTokenKey)
	assert.Equal(t, kbkprovisioning.WriterTokenScopes, byKey[saasAPIOnboardingTokenKey].Scopes)
	assert.Equal(t, kbkprovisioning.ProbeDeploymentZones, byKey[saasAPIOnboardingTokenKey].Probe)

	// KbK's own reporter, which the Kaiten organization reports to its own
	// deployment through: a fleet's scopes, for the same job.
	kbkSelf := kbkprovisioning.ZoneToken(kbkSelfTokenZone, false).Key
	require.Contains(t, byKey, kbkSelf)
	assert.Equal(t, kbkprovisioning.ZoneTokenScopes, byKey[kbkSelf].Scopes)

	// Exactly the fleets plus those three: an extra credential nobody consumes is
	// a live, non-expiring token in the platform credential's revocation
	// cascade.
	assert.Len(t, specs, len(zones)+3)
}

// fixtureFleets stands in for an installation's declared inventory.
func fixtureFleets() []kbkbootstrap.Zone {
	return []kbkbootstrap.Zone{
		{Name: "Kaiten", Slug: "kaiten", Type: "production", Description: "matured customers"},
		{Name: "Demo", Slug: "demo", Type: "production", Description: "evaluation"},
	}
}
