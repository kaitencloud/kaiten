package stripeapp

import (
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

func TestErrorCodeNeverReadsTheMessage(t *testing.T) {
	require.Equal(t, "invalid_grant", errorCode([]byte(`{"error":"invalid_grant","error_description":"rt_secret was revoked"}`)))
	require.Equal(t, "token_revoked", errorCode([]byte(`{"error":{"type":"invalid_request_error","code":"token_revoked","message":"rt_secret"}}`)))
	require.Equal(t, "invalid_request_error", errorCode([]byte(`{"error":{"type":"invalid_request_error","message":"rt_secret"}}`)))
	require.Equal(t, "unknown", errorCode([]byte(`not json`)))
}
