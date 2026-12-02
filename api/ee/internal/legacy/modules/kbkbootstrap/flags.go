package kbkbootstrap

import (
	"context"
	"fmt"
	"log/slog"

	"github.com/google/uuid"
	sdk "github.com/kaitencloud/sdk-go"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/beta"
)

// Feature flag slugs.
const (
	IsKaitenFlagSlug     = "is-kaiten"
	DemoSandboxFlagSlug  = "demo-sandbox"
	PlanBillingFlagSlug  = "plan-billing"
	AiCreditsFlagSlug    = "ai-credits"
	BetaFeaturesFlagSlug = "beta-features"
)

const (
	onVariant  = "on"
	offVariant = "off"
)

// The tracked instance's list of the betas Kaiten let it into, as flag slugs,
// is beta.AccessMetadataKey (betaAccess). A private beta's rule reads it, and an
// organization is let into one by adding the flag's slug to that list.
//
// The list is a MetadataField declared by hand on the KbK, with an enumeration
// of the beta flags' slugs, so that Kaiten refuses a slug that names no beta.
// No instance can be invited to a beta before its slug is in that enumeration:
// a new beta adds it there first, by hand as well. Declaring or editing a field
// needs write:metadata_fields -- a scope this bootstrap's credential does not
// carry (flux/kaiten-kbk.yaml); owner, demo and planBilling were declared by
// hand for the same reason. Until the field exists the list is writable
// undeclared, INSTANCE metadata being tolerant, and nothing checks it.
//
// A beta flag carries its release stage in its metadata under
// beta.StageMetadataKey, next to fallback_value. The stage says who holds the
// switch: at private_beta, Kaiten does, one invited organization at a time. A
// flag with no stage is not a beta.

func configureFeatureFlags(ctx context.Context, client *sdk.Client, platformOrganizationID uuid.UUID) error {
	flags, err := featureFlags(platformOrganizationID)
	if err != nil {
		return err
	}

	for _, flag := range flags {
		if _, err := client.FeatureFlags.Create(ctx, flag); err != nil && !isAlreadyPresent(err) {
			return fmt.Errorf("create feature flag %q: %w", deref(flag.Slug), err)
		}
	}

	slog.InfoContext(ctx, "feature flags configured", "count", len(flags))

	return nil
}

func featureFlags(platformOrganizationID uuid.UUID) ([]sdk.FeatureFlag, error) {
	isKaiten, err := isKaitenFlag(platformOrganizationID)
	if err != nil {
		return nil, err
	}

	demoSandbox, err := demoSandboxFlag()
	if err != nil {
		return nil, err
	}

	planBilling, err := planBillingFlag()
	if err != nil {
		return nil, err
	}

	aiCredits, err := aiCreditsFlag()
	if err != nil {
		return nil, err
	}

	betaFeatures, err := betaFeaturesFlag()
	if err != nil {
		return nil, err
	}

	return []sdk.FeatureFlag{isKaiten, demoSandbox, planBilling, aiCredits, betaFeatures}, nil
}

// isKaitenFlag marks the vendor's own organization, so that metering the fleets does
// not meter the organization doing the metering: Core's reporter skips an
// organization this flag is on for.
//
// It targets the organization id directly, because targetingKey is the evaluating
// organization -- there is exactly one organization this is ever true for, and no
// property of it that would be a better rule.
func isKaitenFlag(platformOrganizationID uuid.UUID) (sdk.FeatureFlag, error) {
	return booleanFlag(
		"IsKaiten",
		IsKaitenFlagSlug,
		"Marks the Kaiten organization so dogfooding usage does not self-report",
		"feature_flag.is_kaiten",
		"Kaiten organization",
		fmt.Sprintf("targetingKey == %q", platformOrganizationID),
	)
}

// demoSandboxFlag is on for organizations whose tracked instance carries metadata
// demo=true, which is what drives self-service demo seeding.
//
// One data-driven rule rather than one rule per organization: Core enriches the
// evaluation context with the calling organization's instance, so marking an
// organization as a sandbox is an edit to its instance's metadata and needs no
// change to the flag. Anything Core cannot resolve to an instance falls through to
// off, which is the safe direction for a gate. Disabling the flag suspends demo
// seeding across every fleet at once.
func demoSandboxFlag() (sdk.FeatureFlag, error) {
	return booleanFlag(
		"Demo Sandbox",
		DemoSandboxFlagSlug,
		"On for organizations whose tracked instance carries metadata demo=true; drives self-service demo seeding. Disable the flag to suspend demo seeding fleet-wide.",
		"feature_flag.demo_sandbox",
		"Demo instances",
		instanceRule("has(__kaiten.instance.metadata.demo) && __kaiten.instance.metadata.demo == true"),
	)
}

// planBillingFlag opens the console's Plan & usage page (billing spec §17.2
// #16, V31-47) to an organization whose tracked instance carries metadata
// planBilling=true: off everywhere until an organization is let in, and turned
// off for all by disabling the flag.
func planBillingFlag() (sdk.FeatureFlag, error) {
	return booleanFlag(
		"Plan & usage",
		PlanBillingFlagSlug,
		"On for organizations whose tracked instance carries metadata planBilling=true; opens the console's Plan & usage page and the customer session behind it. Disable the flag to close it fleet-wide.",
		"feature_flag.plan_billing",
		"Plan & usage enabled",
		instanceRule("has(__kaiten.instance.metadata.planBilling) && __kaiten.instance.metadata.planBilling == true"),
	)
}

// aiCreditsFlag opens the AI credit preview, a private beta, to an
// organization whose tracked instance lists ai-credits in its betaAccess: off
// everywhere until Kaiten invites one, and off for all again by disabling the
// flag.
//
// Kaiten evaluates this one twice over: the console reads it through OFREP, and
// the deployment serving the organization reads it in its own rollout gate
// before every AI operation. Both paths are given the tracked instance's
// registry facts, which is why this targets metadata like the two flags above
// rather than a list of organization ids inside the rule -- letting a customer
// in is then an edit to that customer's own instance, with its audit trail.
//
// It needs a Kaiten release whose rollout gate enriches those facts; before
// one, no rule here can open the preview at all.
func aiCreditsFlag() (sdk.FeatureFlag, error) {
	flag, err := booleanFlag(
		"AI credits",
		AiCreditsFlagSlug,
		"On for organizations whose tracked instance lists ai-credits in its metadata betaAccess; opens the AI credit preview, which answers 403 AIUsage.Disabled while it is off. Disable the flag to close it fleet-wide.",
		"feature_flag.ai_credits",
		"Invited",
		instanceRule(fmt.Sprintf("has(__kaiten.instance.metadata.%[1]s) && '%[2]s' in __kaiten.instance.metadata.%[1]s", beta.AccessMetadataKey, AiCreditsFlagSlug)),
	)
	if err != nil {
		return sdk.FeatureFlag{}, err
	}

	flag.Metadata[beta.StageMetadataKey] = beta.PrivateBeta

	return flag, nil
}

// betaFeaturesFlag opens the console's Beta features page, where an
// organization turns a public or open beta on or off for itself, to an
// organization whose tracked instance carries metadata betaFeatures=true: off
// everywhere until an organization is let in, and turned off for all by
// disabling the flag.
//
// It is the page's gate, not a beta: it carries no stage, so the page never
// lists it. Let an organization in only where the deployment serving it has
// beta_features.enabled, since the page writes through PUT /api/beta-features.
//
// The first organizations are let in one by one, to try the page and its
// route. Opening the page to every organization is then one edit of the flag
// on the KbK, a rule that is always true added after this one, and no
// instance is touched: this bootstrap only creates a flag that is absent, so
// the added rule stays.
func betaFeaturesFlag() (sdk.FeatureFlag, error) {
	return booleanFlag(
		"Beta features",
		BetaFeaturesFlagSlug,
		"On for organizations whose tracked instance carries metadata betaFeatures=true; opens the console's Beta features page, where an organization turns a public or open beta on or off. Add a rule that is always true to open it to every organization; disable the flag to close it fleet-wide.",
		"feature_flag.beta_features",
		"Beta features enabled",
		instanceRule("has(__kaiten.instance.metadata.betaFeatures) && __kaiten.instance.metadata.betaFeatures == true"),
	)
}

// instanceRule guards a rule that reads the tracked instance's metadata for an
// evaluation that has no instance at all. has() tests only the last field of
// its path: has(__kaiten.instance.metadata.demo) raises "no such key: instance"
// when Core resolved no instance, which makes the rule a broken one, logged on
// every evaluation. Behind has(__kaiten.instance) the rule is false instead,
// and the flag serves its default without a warning.
func instanceRule(rule string) string {
	return "has(__kaiten.instance) && " + rule
}

// booleanFlag builds an on/off flag that defaults to off and serves on to whatever
// rule matches. Both flags here have that shape, and both are gates, so both default
// to off: a flag whose targeting has not converged yet must read as "not enabled",
// never as "enabled for everyone".
//
// The variants carry descriptions because CreateFeatureFlagBody requires them,
// even though Core's own schema does not.
func booleanFlag(name, slug, description, eventName, targetingName, targetingRule string) (sdk.FeatureFlag, error) {
	defaultVariant, err := sdk.BasicDefaultVariant(offVariant)
	if err != nil {
		return sdk.FeatureFlag{}, fmt.Errorf("build default variant for feature flag %q: %w", slug, err)
	}

	targeting, err := sdk.BasicVariantTargeting(targetingName, targetingRule, onVariant)
	if err != nil {
		return sdk.FeatureFlag{}, fmt.Errorf("build targeting for feature flag %q: %w", slug, err)
	}

	return sdk.FeatureFlag{
		Name:           name,
		Slug:           ptrTo(slug),
		Description:    ptrTo(description),
		Type:           sdk.FeatureFlagTypeBoolean,
		Enabled:        true,
		EventName:      eventName,
		DefaultVariant: defaultVariant,
		Variants: ptrTo([]sdk.Variant{
			{Name: onVariant, Description: "The flag applies to this evaluation context", Value: true},
			{Name: offVariant, Description: "The flag does not apply to this evaluation context", Value: false},
		}),
		Targetings: ptrTo([]sdk.TargetingsItem{targeting}),
		// fallback_value is what an OFREP consumer serves when it cannot reach
		// Kaiten at all, so it repeats the default variant's value rather than
		// leaving the client to pick one.
		Metadata: map[string]any{"fallback_value": false},
	}, nil
}

// deref reads an optional field of sdk-go's wire model, absent as the zero value.
func deref[T any](value *T) T {
	if value == nil {
		var zero T
		return zero
	}

	return *value
}
