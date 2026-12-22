// Package stripeapp is Kaiten's Stripe App on Kaiten Cloud: the OAuth
// connection of the Stripe connector (CR-003, kaitencloud/brain#130).
//
// Core knows the connection's kind, reads its record and asks for its access
// token through stripe.Options.OAuth. This package holds what only the Cloud
// edition may:
//
//   - config.go: the app's install links and the publishing account's keys;
//   - connect.go: the authorization, which sends the user to Stripe with a
//     single-use state, and the exchange of the code Stripe sends back;
//   - routes.go: the two tenant routes that serve them;
//   - tokens.go and store.go: the token store, which refreshes the access
//     token under a lock and marks a connection lost.
//
// The console's side is app/ee/features/stripe-app: the connect card, the
// reconnect action and the callback.
package stripeapp

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"slices"
	"strings"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/provider"
	"github.com/kaitencloud/kaiten/api/pkg/secretfile"
)

// The deployment's configuration (CR-003 §10). Unset, the connection is not
// offered and nothing here runs.
const (
	envInstallURLLive = "KAITEN_EE_STRIPE_APP_INSTALL_URL_LIVE"
	envInstallURLTest = "KAITEN_EE_STRIPE_APP_INSTALL_URL_TEST"
	envRedirectURI    = "KAITEN_EE_STRIPE_APP_REDIRECT_URI"
	envKeyFileLive    = "KAITEN_EE_STRIPE_APP_KEY_LIVE_FILE"
	envKeyFileTest    = "KAITEN_EE_STRIPE_APP_KEY_TEST_FILE"
)

// stripeAPI is where the token exchange and the refresh are sent.
const stripeAPI = "https://api.stripe.com"

// allowedRedirectURIs are the manifest's allowed_redirect_uris
// (api/ee/stripe-app/stripe-app.json): the console callback of each Kaiten
// Cloud deployment. Stripe sends the user back only to one of them, matched
// exactly, so a deployment configured with another URI fails startup rather
// than every connection at Stripe. TestManifestRedirectURIsAreTheConfigOnes
// keeps the two lists equal; a change is a new app version, reviewed again
// once the app is published.
var allowedRedirectURIs = []string{
	"https://app.kaiten.sh/integrations/connectors/stripe/callback",
	"https://demo.kaiten.sh/integrations/connectors/stripe/callback",
	"https://kaiten-by.kaiten.sh/integrations/connectors/stripe/callback",
	"https://npd.kaiten.cloud/integrations/connectors/stripe/callback",
	"https://npd-kaiten-by.kaiten.cloud/integrations/connectors/stripe/callback",
}

// Mode is one of the app's two install links and keys.
type Mode struct {
	// InstallURL is the mode's link from the app's page in the Stripe
	// Dashboard, to which the authorization adds redirect_uri and state: the
	// External test link on every deployment, app.kaiten.sh included, until
	// the app is published; then the public link of its Settings tab
	// (api/ee/stripe-app/README.md).
	InstallURL string
	// KeyFile holds the publishing account's restricted key of this mode,
	// with only "Connect OAuth: write". Read at each use, so a rotated
	// mounted secret is picked up; a key of the other mode is refused, at
	// startup and at each use.
	KeyFile string
}

func (m Mode) offered() bool { return m.InstallURL != "" && m.KeyFile != "" }

// Config is the app's configuration on this deployment.
type Config struct {
	Live, Test Mode
	// RedirectURI is the console's callback, one of allowedRedirectURIs.
	RedirectURI string
	// APIBase replaces Stripe's API URL; tests point it at a fake.
	APIBase string
}

// Modes are the modes the connection is offered in.
func (c Config) Modes() provider.OAuthModes {
	return provider.OAuthModes{Live: c.Live.offered(), Test: c.Test.offered()}
}

// mode is the configuration of one mode.
func (c Config) mode(livemode bool) Mode {
	if livemode {
		return c.Live
	}
	return c.Test
}

// key reads the publishing account's key for a mode. A key of the other
// mode is an error: Stripe would refuse every grant sent with it as a bad
// grant, and every connection of the mode would be lost at its next refresh.
func (c Config) key(livemode bool) (string, error) {
	m := c.mode(livemode)
	if m.KeyFile == "" {
		return "", errors.New("stripeapp: no key is configured for this mode")
	}
	key, err := secretfile.Read(m.KeyFile)
	if err != nil {
		return "", fmt.Errorf("stripeapp: read the key file: %w", err)
	}
	if key == "" {
		return "", errors.New("stripeapp: the key file is empty")
	}
	if !keyMatchesMode(key, livemode) {
		return "", fmt.Errorf("%w: %s holds %s", errKeyMode, keyFileEnv(livemode), keyKind(key))
	}
	return key, nil
}

// errKeyMode is a key file holding no key of its mode: a configuration
// error of this deployment, never a verdict on a connection.
var errKeyMode = errors.New("stripeapp: the key file holds no key of its mode")

// keyMatchesMode reports whether key is a secret or restricted key of the
// mode.
func keyMatchesMode(key string, livemode bool) bool {
	if livemode {
		return strings.HasPrefix(key, "rk_live_") || strings.HasPrefix(key, "sk_live_")
	}
	return strings.HasPrefix(key, "rk_test_") || strings.HasPrefix(key, "sk_test_")
}

// keyKind says what kind of key a file holds, never the key.
func keyKind(key string) string {
	switch {
	case keyMatchesMode(key, true):
		return "a live-mode key"
	case keyMatchesMode(key, false):
		return "a test-mode key"
	default:
		return "no Stripe secret or restricted key"
	}
}

// keyFileEnv is the variable naming a mode's key file.
func keyFileEnv(livemode bool) string {
	if livemode {
		return envKeyFileLive
	}
	return envKeyFileTest
}

func (c Config) apiBase() string {
	if c.APIBase != "" {
		return strings.TrimRight(c.APIBase, "/")
	}
	return stripeAPI
}

// ConfigFromEnv reads the configuration. configured is false when nothing is
// set: the deployment does not offer the connection. A configuration set in
// part is an error, for startup to fail on rather than offer a connection
// that cannot be completed.
func ConfigFromEnv() (cfg Config, configured bool, err error) {
	cfg = Config{
		Live:        Mode{InstallURL: strings.TrimSpace(os.Getenv(envInstallURLLive)), KeyFile: strings.TrimSpace(os.Getenv(envKeyFileLive))},
		Test:        Mode{InstallURL: strings.TrimSpace(os.Getenv(envInstallURLTest)), KeyFile: strings.TrimSpace(os.Getenv(envKeyFileTest))},
		RedirectURI: strings.TrimSpace(os.Getenv(envRedirectURI)),
	}
	if cfg == (Config{}) {
		return Config{}, false, nil
	}
	if err := cfg.validate(); err != nil {
		return Config{}, false, err
	}
	return cfg, true, nil
}

// validate checks the configuration. A key file readable at startup is
// checked to hold a key of its mode; one that is not readable yet is read,
// and checked, at each use.
func (c Config) validate() error {
	var problems []string
	for _, mode := range []struct {
		name     string
		livemode bool
		m        Mode
	}{{"LIVE", true, c.Live}, {"TEST", false, c.Test}} {
		name, m := mode.name, mode.m
		switch {
		case m.InstallURL != "" && m.KeyFile == "":
			problems = append(problems, fmt.Sprintf("KAITEN_EE_STRIPE_APP_INSTALL_URL_%s is set without KAITEN_EE_STRIPE_APP_KEY_%s_FILE", name, name))
		case m.InstallURL == "" && m.KeyFile != "":
			problems = append(problems, fmt.Sprintf("KAITEN_EE_STRIPE_APP_KEY_%s_FILE is set without KAITEN_EE_STRIPE_APP_INSTALL_URL_%s", name, name))
		case m.InstallURL != "" && !isHTTPS(m.InstallURL):
			problems = append(problems, fmt.Sprintf("KAITEN_EE_STRIPE_APP_INSTALL_URL_%s is not an https URL", name))
		}
		if m.offered() {
			if key, err := secretfile.Read(m.KeyFile); err == nil && key != "" && !keyMatchesMode(key, mode.livemode) {
				problems = append(problems, fmt.Sprintf("KAITEN_EE_STRIPE_APP_KEY_%s_FILE holds %s, not a %s-mode one", name, keyKind(key), strings.ToLower(name)))
			}
		}
	}
	if !c.Live.offered() && !c.Test.offered() {
		problems = append(problems, "no mode is configured: set an install link and its key file for live or test")
	}
	if !slices.Contains(allowedRedirectURIs, c.RedirectURI) {
		problems = append(problems, "KAITEN_EE_STRIPE_APP_REDIRECT_URI must be this deployment's console callback, as listed in the app's allowed_redirect_uris (api/ee/stripe-app/stripe-app.json)")
	}
	if len(problems) > 0 {
		return fmt.Errorf("stripe app configuration: %s", strings.Join(problems, "; "))
	}
	return nil
}

func isHTTPS(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && u.Scheme == "https" && u.Host != ""
}
