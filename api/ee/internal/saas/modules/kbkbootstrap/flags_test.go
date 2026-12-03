package kbkbootstrap

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/google/uuid"
	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// marshalFlag renders a flag the way the SDK sends it. The rollout strategies are
// unions with unexported arms, so the wire form is the only place their contents can
// be read back -- and it is the form Core actually validates.
func marshalFlag(t *testing.T, flag sdk.FeatureFlag) map[string]any {
	t.Helper()

	encoded, err := json.Marshal(flag)
	require.NoError(t, err)

	decoded := map[string]any{}
	require.NoError(t, json.Unmarshal(encoded, &decoded))

	return decoded
}

func firstTargeting(t *testing.T, flag map[string]any) map[string]any {
	t.Helper()

	targetings, ok := flag["targetings"].([]any)
	require.True(t, ok, "flag carries no targetings")
	require.Len(t, targetings, 1)

	targeting, ok := targetings[0].(map[string]any)
	require.True(t, ok)

	return targeting
}

func TestIsKaitenFlagTargetsThePlatformOrganizationItself(t *testing.T) {
	t.Parallel()

	organizationID := uuid.MustParse(testPlatformOrganizationID)

	flag, err := isKaitenFlag(organizationID)
	require.NoError(t, err)

	assert.Equal(t, IsKaitenFlagSlug, deref(flag.Slug))

	// The rule names the organization directly: there is exactly one organization
	// this is ever true for, and no property of it that would be a better rule.
	targeting := firstTargeting(t, marshalFlag(t, flag))
	assert.Equal(t, "targetingKey == \""+organizationID.String()+"\"", targeting["rule"])
	assert.Equal(t, onVariant, targeting["variant"])
}

func TestDemoSandboxFlagTargetsInstanceMetadata(t *testing.T) {
	t.Parallel()

	flag, err := demoSandboxFlag()
	require.NoError(t, err)

	assert.Equal(t, DemoSandboxFlagSlug, deref(flag.Slug))

	// One data-driven rule, so marking an organization as a sandbox is an edit to
	// its instance's metadata rather than a change to the flag.
	targeting := firstTargeting(t, marshalFlag(t, flag))
	assert.Equal(t, "has(__kaiten.instance) && has(__kaiten.instance.metadata.demo) && __kaiten.instance.metadata.demo == true", targeting["rule"])
	assert.Equal(t, onVariant, targeting["variant"])
}

// Both flags are gates, so both must read as "not enabled" for anything their
// targeting does not match -- including an OFREP consumer that cannot reach Kaiten.
func TestEveryFlagDefaultsToOff(t *testing.T) {
	t.Parallel()

	flags, err := featureFlags(uuid.MustParse(testPlatformOrganizationID))
	require.NoError(t, err)
	require.Len(t, flags, 5)

	for _, flag := range flags {
		slug := deref(flag.Slug)

		assert.Equal(t, sdk.FeatureFlagTypeBoolean, flag.Type, "flag %q is not a boolean", slug)
		assert.True(t, flag.Enabled, "flag %q is not enabled, so its targeting never runs", slug)
		assert.NotEmpty(t, flag.EventName, "flag %q has no event name", slug)
		assert.NotEmpty(t, deref(flag.Description), "flag %q has no description", slug)

		encoded := marshalFlag(t, flag)

		defaultVariant, ok := encoded["default_variant"].(map[string]any)
		require.True(t, ok, "flag %q carries no default variant", slug)
		assert.Equal(t, offVariant, defaultVariant["value"], "flag %q does not default to off", slug)

		metadata, ok := encoded["metadata"].(map[string]any)
		require.True(t, ok, "flag %q carries no metadata", slug)
		assert.Equal(t, false, metadata["fallback_value"], "flag %q has no offline fallback", slug)

		// Only ai-credits is a beta; the others carry exactly the fallback.
		if slug != AiCreditsFlagSlug {
			assert.Equal(t, map[string]any{"fallback_value": false}, metadata, "flag %q is not a beta and carries a stage", slug)
		}

		// CreateFeatureFlagBody requires a description on every variant, which
		// Core's own schema does not -- omitting one is a 422, not a blank label.
		require.NotNil(t, flag.Variants, "flag %q offers no variants", slug)
		require.Len(t, *flag.Variants, 2)
		names := []string{}
		for _, variant := range *flag.Variants {
			assert.NotEmpty(t, variant.Description, "variant %q of flag %q has no description", variant.Name, slug)
			names = append(names, variant.Name)
		}
		assert.Equal(t, []string{onVariant, offVariant}, names, "flag %q does not offer both variants", slug)
	}
}

// The Plan & usage page opens to an organization an operator lets in, by
// marking its tracked instance, and to nobody before (V31-47).
func TestPlanBillingFlagTargetsInstanceMetadata(t *testing.T) {
	t.Parallel()

	flag, err := planBillingFlag()
	require.NoError(t, err)

	assert.Equal(t, PlanBillingFlagSlug, deref(flag.Slug))
	require.NotNil(t, flag.Targetings)
	require.Len(t, *flag.Targetings, 1)
	raw, err := json.Marshal((*flag.Targetings)[0])
	require.NoError(t, err)
	assert.Contains(t, string(raw), "__kaiten.instance.metadata.planBilling == true")
}

// The Beta features page opens to an organization an operator lets in, by
// marking its tracked instance, and to nobody before. It is the page's gate,
// not a beta: a stage on it would make the page list its own gate.
func TestBetaFeaturesFlagTargetsInstanceMetadataAndIsNotABeta(t *testing.T) {
	t.Parallel()

	flag, err := betaFeaturesFlag()
	require.NoError(t, err)

	assert.Equal(t, BetaFeaturesFlagSlug, deref(flag.Slug))

	encoded := marshalFlag(t, flag)
	targeting := firstTargeting(t, encoded)
	assert.Equal(t,
		"has(__kaiten.instance) && has(__kaiten.instance.metadata.betaFeatures) && __kaiten.instance.metadata.betaFeatures == true",
		targeting["rule"])
	assert.Equal(t, onVariant, targeting["variant"])

	assert.Equal(t, map[string]any{"fallback_value": false}, encoded["metadata"])
}

// The AI credit preview is a private beta: an organization is let in by
// listing ai-credits in its tracked instance's betaAccess, never by naming
// organizations in the rule -- so letting a customer in is an edit to that
// customer's own instance.
func TestAiCreditsFlagIsAPrivateBetaOpenedThroughBetaAccess(t *testing.T) {
	t.Parallel()

	flag, err := aiCreditsFlag()
	require.NoError(t, err)

	assert.Equal(t, AiCreditsFlagSlug, deref(flag.Slug))

	encoded := marshalFlag(t, flag)
	targeting := firstTargeting(t, encoded)
	assert.Equal(t, "Invited", targeting["name"])
	assert.Equal(t,
		"has(__kaiten.instance) && has(__kaiten.instance.metadata.betaAccess) && 'ai-credits' in __kaiten.instance.metadata.betaAccess",
		targeting["rule"])
	assert.Equal(t, onVariant, targeting["variant"])

	assert.Equal(t, map[string]any{"fallback_value": false, "stage": "private_beta"}, encoded["metadata"])
}

// Every rule reading instance metadata is guarded. An unguarded one raises on
// an instance that carries no such key, which makes it a BROKEN rule -- and
// kaiten's rollout readers refuse the whole flag when any rule is broken, not
// just the one that broke. So one organization that was never let in would cost
// every other organization its answer.
func TestEveryMetadataRuleIsGuarded(t *testing.T) {
	t.Parallel()

	flags, err := featureFlags(uuid.MustParse(testPlatformOrganizationID))
	require.NoError(t, err)

	guarded := 0
	for _, flag := range flags {
		raw, err := json.Marshal(flag.Targetings)
		require.NoError(t, err)
		rule := string(raw)
		if !strings.Contains(rule, "__kaiten.instance.metadata.") {
			continue
		}
		guarded++
		assert.Contains(t, rule, "has(__kaiten.instance.metadata.",
			"flag %q reads instance metadata without has()", deref(flag.Slug))
		// has() tests the last field of its path only: without an instance the
		// rule raises on the instance itself, so the instance is tested first.
		// The rule is read from its JSON, where && is escaped.
		assert.Contains(t, rule, `has(__kaiten.instance) \u0026\u0026 has(__kaiten.instance.metadata.`,
			"flag %q reads instance metadata without testing that there is an instance", deref(flag.Slug))
	}
	assert.Equal(t, 4, guarded, "demo-sandbox, plan-billing, ai-credits and beta-features read instance metadata")
}
