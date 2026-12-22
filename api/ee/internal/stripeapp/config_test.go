package stripeapp

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/provider"
)

func setEnv(t *testing.T, values map[string]string) {
	t.Helper()
	for _, name := range []string{envInstallURLLive, envInstallURLTest, envRedirectURI, envKeyFileLive, envKeyFileTest} {
		t.Setenv(name, values[name])
	}
}

const (
	liveLink = "https://marketplace.stripe.com/oauth/v2/authorize?client_id=ca_1"
	testLink = "https://marketplace.stripe.com/oauth/v2/test/authorize?client_id=ca_1"
	callback = "https://app.kaiten.sh/integrations/connectors/stripe/callback"
)

func TestConfigFromEnv(t *testing.T) {
	t.Run("nothing set: not offered", func(t *testing.T) {
		setEnv(t, nil)
		_, configured, err := ConfigFromEnv()
		require.NoError(t, err)
		require.False(t, configured)
	})

	t.Run("test mode only", func(t *testing.T) {
		setEnv(t, map[string]string{envInstallURLTest: testLink, envKeyFileTest: "/run/secrets/stripe-app-test", envRedirectURI: callback})
		cfg, configured, err := ConfigFromEnv()
		require.NoError(t, err)
		require.True(t, configured)
		require.Equal(t, provider.OAuthModes{Live: false, Test: true}, cfg.Modes())
		require.Equal(t, stripeAPI, cfg.apiBase())
	})

	t.Run("every console callback of the manifest", func(t *testing.T) {
		for _, redirectURI := range allowedRedirectURIs {
			setEnv(t, map[string]string{envInstallURLTest: testLink, envKeyFileTest: "/k", envRedirectURI: redirectURI})
			cfg, configured, err := ConfigFromEnv()
			require.NoError(t, err, redirectURI)
			require.True(t, configured)
			require.Equal(t, redirectURI, cfg.RedirectURI)
		}
	})

	for name, values := range map[string]map[string]string{
		"a link without its key":               {envInstallURLLive: liveLink, envRedirectURI: callback},
		"a key without its link":               {envKeyFileTest: "/k", envInstallURLLive: liveLink, envKeyFileLive: "/k", envRedirectURI: callback},
		"no redirect URI":                      {envInstallURLLive: liveLink, envKeyFileLive: "/k"},
		"a redirect URI over http":             {envInstallURLLive: liveLink, envKeyFileLive: "/k", envRedirectURI: "http://app.kaiten.sh/integrations/connectors/stripe/callback"},
		"a redirect URI the manifest lacks":    {envInstallURLLive: liveLink, envKeyFileLive: "/k", envRedirectURI: "https://staging.kaiten.sh/integrations/connectors/stripe/callback"},
		"a redirect URI with a trailing slash": {envInstallURLLive: liveLink, envKeyFileLive: "/k", envRedirectURI: callback + "/"},
		"a link that is not https":             {envInstallURLLive: "http://marketplace.stripe.com/x", envKeyFileLive: "/k", envRedirectURI: callback},
		"only the redirect URI set":            {envRedirectURI: callback},
	} {
		t.Run(name+": startup fails", func(t *testing.T) {
			setEnv(t, values)
			_, configured, err := ConfigFromEnv()
			require.Error(t, err)
			require.False(t, configured)
		})
	}
}

// A key file of the other mode would have Stripe refuse every grant of the
// mode as a bad one: startup fails on it when the file is readable, and each
// use refuses it. Neither says the key.
func TestConfigRefusesAKeyOfTheOtherMode(t *testing.T) {
	dir := t.TempDir()
	write := func(name, key string) string {
		path := filepath.Join(dir, name)
		require.NoError(t, os.WriteFile(path, []byte(key+"\n"), 0o600))
		return path
	}
	restrictedTest, restrictedLive := write("rk_test", "rk_test_Secret1"), write("rk_live", "rk_live_Secret2")
	secretTest, publishable := write("sk_test", "sk_test_Secret3"), write("pk_live", "pk_live_Secret4")

	for name, tc := range map[string]struct {
		values  map[string]string
		problem string
	}{
		"a test key in the live file": {
			values:  map[string]string{envInstallURLLive: liveLink, envKeyFileLive: restrictedTest, envRedirectURI: callback},
			problem: "KAITEN_EE_STRIPE_APP_KEY_LIVE_FILE holds a test-mode key, not a live-mode one",
		},
		"a live key in the test file": {
			values:  map[string]string{envInstallURLTest: testLink, envKeyFileTest: restrictedLive, envRedirectURI: callback},
			problem: "KAITEN_EE_STRIPE_APP_KEY_TEST_FILE holds a live-mode key, not a test-mode one",
		},
		"no secret or restricted key": {
			values:  map[string]string{envInstallURLLive: liveLink, envKeyFileLive: publishable, envRedirectURI: callback},
			problem: "KAITEN_EE_STRIPE_APP_KEY_LIVE_FILE holds no Stripe secret or restricted key",
		},
	} {
		t.Run(name+": startup fails", func(t *testing.T) {
			setEnv(t, tc.values)
			_, configured, err := ConfigFromEnv()
			require.Error(t, err)
			require.False(t, configured)
			require.Contains(t, err.Error(), tc.problem)
			require.NotContains(t, err.Error(), "Secret", "the key is never said")
		})
	}

	t.Run("each file holding a key of its mode", func(t *testing.T) {
		setEnv(t, map[string]string{
			envInstallURLLive: liveLink, envKeyFileLive: restrictedLive,
			envInstallURLTest: testLink, envKeyFileTest: secretTest, envRedirectURI: callback,
		})
		cfg, configured, err := ConfigFromEnv()
		require.NoError(t, err)
		require.True(t, configured)
		live, err := cfg.key(true)
		require.NoError(t, err)
		require.Equal(t, "rk_live_Secret2", live)
		test, err := cfg.key(false)
		require.NoError(t, err)
		require.Equal(t, "sk_test_Secret3", test)
	})

	t.Run("a key file swapped after startup is refused at its use", func(t *testing.T) {
		cfg := Config{Live: Mode{InstallURL: liveLink, KeyFile: publishable}, Test: Mode{InstallURL: testLink, KeyFile: restrictedLive}}
		for _, livemode := range []bool{true, false} {
			_, err := cfg.key(livemode)
			require.ErrorIs(t, err, errKeyMode)
			require.NotContains(t, err.Error(), "Secret")
		}
	})
}

func TestErrorCodeNeverReadsTheMessage(t *testing.T) {
	require.Equal(t, "invalid_grant", errorCode([]byte(`{"error":"invalid_grant","error_description":"rt_secret was revoked"}`)))
	require.Equal(t, "token_revoked", errorCode([]byte(`{"error":{"type":"invalid_request_error","code":"token_revoked","message":"rt_secret"}}`)))
	require.Equal(t, "invalid_request_error", errorCode([]byte(`{"error":{"type":"invalid_request_error","message":"rt_secret"}}`)))
	require.Equal(t, "unknown", errorCode([]byte(`not json`)))
}
