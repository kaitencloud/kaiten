package runtime

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	svix "github.com/svix/svix-webhooks/go"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/config"
	"github.com/kaitencloud/kaiten/api/pkg/secretfile"
)

func validateUnifiedProfile(profile string, cfg config.Config) error {
	if !cfg.Svix.IdempotentBilling {
		return errors.New("unified SaaS requires idempotent webhook usage reporting")
	}
	if cfg.Kaiten.DogfoodingAPIURL == "" {
		return errors.New("unified SaaS requires an explicit control-plane API URL")
	}
	switch profile {
	case "", "fleet":
		if cfg.Onboarding.Enabled || cfg.Kaiten.ClerkDeleteTokenFile != "" || cfg.Svix.WebhooksSigningSecretPath != "" || cfg.Svix.ClerkWebhookSigningSecretPath != "" {
			return errors.New("unified fleet profile does not support vendor callbacks")
		}
	case "vendor":
		return validateVendorInputs(cfg)
	default:
		return errors.New("unified SaaS profile must be fleet or vendor")
	}
	return nil
}

// Validate existing runtime inputs before opening the database or starting any
// worker. Vendor callbacks never depend on rerunning the bootstrap jobs.
func validateVendorInputs(cfg config.Config) error {
	if strings.TrimRight(cfg.Kaiten.APIURL, "/") != strings.TrimRight(cfg.Kaiten.DogfoodingAPIURL, "/") {
		return errors.New("unified vendor profile must use its own KbK control plane")
	}
	for _, endpoint := range []struct{ name, value string }{
		{"Core API", cfg.Kaiten.APIURL},
		{"Platform API", cfg.Kaiten.PlatformAPIURL},
	} {
		u, err := url.Parse(endpoint.value)
		if err != nil || u.Host == "" || (u.Scheme != "https" && u.Scheme != "http") || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
			return fmt.Errorf("unified vendor profile requires an explicit %s URL", endpoint.name)
		}
	}
	if !cfg.Onboarding.Enabled || strings.TrimSpace(cfg.Onboarding.CheckoutZoneSlug) == "" || strings.TrimSpace(cfg.Svix.APIKey) == "" {
		return errors.New("unified vendor profile requires checkout onboarding and an outbound Svix credential")
	}
	if cfg.Onboarding.CheckoutSweepInterval <= 0 {
		return errors.New("unified vendor profile requires a positive checkout sweep interval")
	}
	for _, input := range []struct{ name, path string }{
		{"Dogfooding token", cfg.Kaiten.DogfoodingTokenFile},
		{"onboarding token", cfg.Kaiten.OnboardingKbKTokenFile},
		{"Clerk deletion token", cfg.Kaiten.ClerkDeleteTokenFile},
	} {
		if value, err := secretfile.Read(input.path); err != nil || value == "" {
			return fmt.Errorf("unified vendor profile requires a readable, nonempty %s file", input.name)
		}
	}
	for _, input := range []struct{ name, path string }{
		{"onboarding signing key", cfg.Svix.OnboardingSigningSecretPath},
		{"Svix webhook signing key", cfg.Svix.WebhooksSigningSecretPath},
		{"Clerk webhook signing key", cfg.Svix.ClerkWebhookSigningSecretPath},
	} {
		key, err := secretfile.Read(input.path)
		if err != nil || key == "" {
			return fmt.Errorf("unified vendor profile requires a readable, nonempty %s file", input.name)
		}
		if _, err := svix.NewWebhook(key); err != nil {
			return fmt.Errorf("unified vendor profile has an invalid %s", input.name)
		}
	}
	for _, input := range []struct{ name, path string }{
		{"Clerk application", cfg.Clerk.ApplicationKeyDir},
		{"Svix environment", cfg.Svix.EnvironmentKeyDir},
	} {
		if !hasProviderKeys(input.path) {
			return fmt.Errorf("unified vendor profile requires a nonempty %s key directory with readable, nonempty keys", input.name)
		}
	}
	return nil
}

// The chart projects only configured names, requiring each key at mount time.
// Kubernetes also adds its own ..data and revision entries to the projection.
func hasProviderKeys(dir string) bool {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return false
	}
	found := false
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), "..") {
			continue
		}
		if value, err := secretfile.Read(filepath.Join(dir, entry.Name())); err != nil || value == "" {
			return false
		}
		found = true
	}
	return found
}
