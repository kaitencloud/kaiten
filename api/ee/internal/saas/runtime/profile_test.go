package runtime

import (
	"encoding/base64"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/config"
)

func TestUnifiedProfile(t *testing.T) {
	t.Parallel()
	cfg := config.Config{Kaiten: config.Kaiten{DogfoodingAPIURL: "https://kbk.example.invalid/api"}, Svix: config.Svix{IdempotentBilling: true}}
	require.NoError(t, validateUnifiedProfile("", cfg))
	require.NoError(t, validateUnifiedProfile("fleet", cfg))
	require.ErrorContains(t, validateUnifiedProfile("other", cfg), "must be fleet or vendor")
	cfg.Svix.WebhooksSigningSecretPath = "/fixture/webhook-key"
	require.ErrorContains(t, validateUnifiedProfile("fleet", cfg), "does not support vendor callbacks")
}

func TestVendorProfileUsesExistingInputs(t *testing.T) {
	t.Parallel()
	fixture := t.TempDir()
	file := func(name string) string {
		p := filepath.Join(fixture, name)
		require.NoError(t, os.WriteFile(p, []byte("fixture-only-"+name), 0o600))
		return p
	}
	signing := func(name string) string {
		p := filepath.Join(fixture, name)
		require.NoError(t, os.WriteFile(p, []byte("whsec_"+base64.StdEncoding.EncodeToString([]byte("fixture-only-"+name))), 0o600))
		return p
	}
	providerDir := func(name string) string {
		dir := t.TempDir()
		require.NoError(t, os.WriteFile(filepath.Join(dir, name), []byte("fixture-provider-key"), 0o600))
		return dir
	}
	cfg := config.Config{
		Kaiten: config.Kaiten{
			APIURL:                 "https://kbk.example.invalid/api",
			DogfoodingAPIURL:       "https://kbk.example.invalid/api/",
			DogfoodingTokenFile:    file("dogfooding"),
			OnboardingKbKTokenFile: file("onboarding-token"),
			ClerkDeleteTokenFile:   file("clerk-deletion"),
		},
		Onboarding: config.Onboarding{Enabled: true, CheckoutZoneSlug: "kbk-fixture", CheckoutSweepInterval: time.Hour},
		Clerk:      config.Clerk{ApplicationKeyDir: providerDir("clerk")},
		Svix: config.Svix{
			APIKey:                        "stub",
			IdempotentBilling:             true,
			OnboardingSigningSecretPath:   signing("onboarding-signing"),
			WebhooksSigningSecretPath:     signing("svix-signing"),
			ClerkWebhookSigningSecretPath: signing("clerk-signing"),
			EnvironmentKeyDir:             providerDir("svix"),
		},
	}
	require.NoError(t, validateUnifiedProfile("vendor", cfg))
	t.Run("generic webhook key does not block startup", func(t *testing.T) {
		withInvalidKey := cfg
		withInvalidKey.Svix.WebhooksSigningSecretPath = file("malformed-generic-signing")
		require.NoError(t, validateUnifiedProfile("vendor", withInvalidKey))
	})
	remote := cfg
	remote.Kaiten.DogfoodingAPIURL = "https://other.example.invalid/api"
	require.ErrorContains(t, validateUnifiedProfile("vendor", remote), "its own KbK control plane")
	insecure := cfg
	insecure.Kaiten.APIURL, insecure.Kaiten.DogfoodingAPIURL = "/api", "/api"
	require.ErrorContains(t, validateUnifiedProfile("vendor", insecure), "Core API URL")
	noSweep := cfg
	noSweep.Onboarding.CheckoutSweepInterval = 0
	require.ErrorContains(t, validateUnifiedProfile("vendor", noSweep), "positive checkout sweep interval")
	noApplications := cfg
	noApplications.Clerk.ApplicationKeyDir = t.TempDir()
	require.ErrorContains(t, validateUnifiedProfile("vendor", noApplications), "Clerk application key directory")
	require.NoError(t, os.WriteFile(filepath.Join(noApplications.Clerk.ApplicationKeyDir, "empty"), nil, 0o600))
	require.ErrorContains(t, validateUnifiedProfile("vendor", noApplications), "Clerk application key directory")
	require.NoError(t, os.WriteFile(cfg.Svix.OnboardingSigningSecretPath, []byte("whsec_not-base64!"), 0o600))
	require.ErrorContains(t, validateUnifiedProfile("vendor", cfg), "invalid onboarding signing key")
	require.NoError(t, os.Truncate(cfg.Svix.OnboardingSigningSecretPath, 0))
	require.ErrorContains(t, validateUnifiedProfile("vendor", cfg), "onboarding signing key")
}
