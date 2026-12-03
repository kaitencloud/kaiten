package legacyadmin

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"strings"

	"k8s.io/client-go/kubernetes"

	"github.com/kaitencloud/kaiten/api/ee/internal/commands/legacyadmin/svixprovisioning"
)

// provisionSvix provisions this deployment's own Svix environment:
// ensures it exists, mints (or reuses) its API token, keeps its event-type
// catalog in sync with kaiten's OpenAPI spec, and points the
// INSTANCE_CREATED endpoint at saas-api's onboarding handler.
//
// onboardingAppID is the Svix application's Uid, which is the Kaiten
// platform organization's id: one application per organization, so the
// caller supplies it rather than the environment declaring it. Empty
// leaves the onboarding endpoint alone -- the environment and its event
// types are still provisioned.
//
// The org-wide Svix root token (read via AWS, see
// cmd/admin-tools/svixprovisioning/aws.go) is only ever touched when no
// token exists yet for this environment - on every subsequent run (e.g.
// every `helm upgrade`), only the already-minted per-environment token is
// used, to keep root-key access to a minimum.
func provisionSvix(ctx context.Context, cfg svixBootstrapConfig, k8sClient kubernetes.Interface, onboardingAppID string) error {
	envToken, err := svixprovisioning.ExistingTokenFromSecret(ctx, k8sClient, cfg.namespace, cfg.secretName, cfg.secretKey)
	if err != nil {
		return fmt.Errorf("check existing token secret: %w", err)
	}

	if envToken == "" {
		slog.Info("no existing svix token found, bootstrapping environment", "environment", cfg.environmentName)

		rootToken, err := svixprovisioning.FetchRootToken(ctx, cfg.awsRegion, cfg.rootReaderRoleARN, cfg.rootSecretID)
		if err != nil {
			return fmt.Errorf("fetch svix root token: %w", err)
		}

		env, err := svixprovisioning.EnsureEnvironment(ctx, rootToken, cfg.environmentName, cfg.environmentType)
		if err != nil {
			return fmt.Errorf("ensure svix environment: %w", err)
		}
		slog.Info("svix environment ready", "id", env.Id, "name", env.Name, "type", env.Type, "region", env.Region)

		envToken, err = svixprovisioning.MintEnvironmentToken(ctx, rootToken, env.Id, cfg.tokenName)
		if err != nil {
			return fmt.Errorf("mint svix environment token: %w", err)
		}

		if err := svixprovisioning.UpsertTokenSecret(ctx, k8sClient, cfg.namespace, cfg.secretName, cfg.secretKey, envToken); err != nil {
			return fmt.Errorf("write svix token secret: %w", err)
		}
		slog.Info("svix environment token minted and stored", "secret", cfg.secretName)
	} else {
		slog.Info("existing svix token found, skipping environment/token bootstrap", "secret", cfg.secretName)
	}

	if cfg.openapiSpecURL != "" {
		declared, err := svixprovisioning.ImportEventTypes(ctx, envToken, cfg.openapiSpecURL)
		if err != nil {
			return fmt.Errorf("import event types: %w", err)
		}
		slog.Info("svix event types imported", "spec", cfg.openapiSpecURL, "eventTypes", declared)
	} else {
		slog.Warn("SVIX_OPENAPI_SPEC_URL not set, skipping event type import")
	}

	if onboardingAppID != "" && cfg.onboardingURL != "" {
		endpointID, err := svixprovisioning.EnsureOnboardingEndpoint(ctx, envToken, onboardingAppID, cfg.onboardingURL, cfg.onboardingEventTypes)
		if err != nil {
			return fmt.Errorf("ensure onboarding svix endpoint: %w", err)
		}

		// Endpoint secrets, unlike management API tokens, are freely
		// re-readable - always fetch and write the current value rather than
		// skipping when one's already stored. The consuming side (onboarding's
		// svixVerifier) reads its secret from a volume-mounted Secret on every
		// request, so writing here is enough to take effect - no Helm
		// re-render, no Flux reconcile, no pod restart needed.
		signingSecret, err := svixprovisioning.FetchEndpointSecret(ctx, envToken, onboardingAppID, endpointID)
		if err != nil {
			return fmt.Errorf("fetch onboarding svix endpoint secret: %w", err)
		}
		if err := svixprovisioning.UpsertTokenSecret(ctx, k8sClient, cfg.namespace, cfg.secretName, cfg.onboardingSecretKey, signingSecret); err != nil {
			return fmt.Errorf("write onboarding signing secret: %w", err)
		}
		slog.Info("onboarding svix endpoint ready", "endpointId", endpointID, "url", cfg.onboardingURL)
	}

	return nil
}

type svixBootstrapConfig struct {
	awsRegion            string
	rootReaderRoleARN    string
	rootSecretID         string
	environmentName      string
	environmentType      string
	openapiSpecURL       string
	namespace            string
	secretName           string
	secretKey            string
	tokenName            string
	onboardingURL        string
	onboardingEventTypes []string
	onboardingSecretKey  string
}

func loadSvixBootstrapConfig() (svixBootstrapConfig, error) {
	cfg := svixBootstrapConfig{
		awsRegion:            os.Getenv("AWS_REGION"),
		rootReaderRoleARN:    os.Getenv("SVIX_ROOT_READER_ROLE_ARN"),
		rootSecretID:         os.Getenv("SVIX_ROOT_SECRET_ID"),
		environmentName:      os.Getenv("SVIX_ENVIRONMENT_NAME"),
		environmentType:      os.Getenv("SVIX_ENVIRONMENT_TYPE"),
		openapiSpecURL:       os.Getenv("SVIX_OPENAPI_SPEC_URL"),
		namespace:            os.Getenv("POD_NAMESPACE"),
		secretName:           os.Getenv("KAITEN_SVIX_SECRET_NAME"),
		secretKey:            envOrDefault("KAITEN_SVIX_SECRET_KEY", "svix_api_key"),
		tokenName:            envOrDefault("KAITEN_SVIX_TOKEN_NAME", "kaiten-managed"),
		onboardingURL:        os.Getenv("SVIX_ONBOARDING_URL"),
		onboardingEventTypes: splitUniqueNonEmpty(os.Getenv("SVIX_ONBOARDING_EVENT_TYPES")),
		onboardingSecretKey:  envOrDefault("KAITEN_ONBOARDING_SECRET_KEY", "onboarding_svix_signing_secret"),
	}

	var missing []string
	for name, value := range map[string]string{
		"AWS_REGION":                cfg.awsRegion,
		"SVIX_ROOT_READER_ROLE_ARN": cfg.rootReaderRoleARN,
		"SVIX_ROOT_SECRET_ID":       cfg.rootSecretID,
		"SVIX_ENVIRONMENT_NAME":     cfg.environmentName,
		"SVIX_ENVIRONMENT_TYPE":     cfg.environmentType,
		"POD_NAMESPACE":             cfg.namespace,
		"KAITEN_SVIX_SECRET_NAME":   cfg.secretName,
	} {
		if value == "" {
			missing = append(missing, name)
		}
	}
	if len(missing) > 0 {
		return svixBootstrapConfig{}, fmt.Errorf("missing required env vars: %v", missing)
	}
	if cfg.environmentType != "development" && cfg.environmentType != "production" {
		return svixBootstrapConfig{}, errors.New(`SVIX_ENVIRONMENT_TYPE must be "development" or "production"`)
	}

	return cfg, nil
}

func envOrDefault(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

// splitUniqueNonEmpty reads a comma-separated list: entries trimmed, empty ones
// dropped, and each kept once, in the order of its first appearance.
//
// Once, because the list is an endpoint's filter types, which Svix keeps as a
// set: a type listed twice would never compare equal to what Svix stored, and
// every bootstrap would rewrite an endpoint that is already right.
func splitUniqueNonEmpty(s string) []string {
	var out []string
	seen := map[string]bool{}
	for part := range strings.SplitSeq(s, ",") {
		trimmed := strings.TrimSpace(part)
		if trimmed == "" || seen[trimmed] {
			continue
		}
		seen[trimmed] = true
		out = append(out, trimmed)
	}
	return out
}
