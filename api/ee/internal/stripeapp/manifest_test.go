package stripeapp

import (
	"encoding/json"
	"image/png"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"testing"

	"github.com/stretchr/testify/require"
)

// manifestDir is the app beside this package: api/ee/stripe-app.
var manifestDir = filepath.Join("..", "..", "stripe-app")

type manifest struct {
	ID                  string   `json:"id"`
	Name                string   `json:"name"`
	Icon                string   `json:"icon"`
	DistributionType    string   `json:"distribution_type"`
	StripeAPIAccessType string   `json:"stripe_api_access_type"`
	SandboxInstall      bool     `json:"sandbox_install_compatible"`
	AllowedRedirectURIs []string `json:"allowed_redirect_uris"`
	Permissions         []struct {
		Permission string `json:"permission"`
		Purpose    string `json:"purpose"`
	} `json:"permissions"`
}

func readManifest(t *testing.T) manifest {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join(manifestDir, "stripe-app.json"))
	require.NoError(t, err)
	var m manifest
	require.NoError(t, json.Unmarshal(raw, &m))
	return m
}

// The permissions are what the Stripe adapter's calls need, and nothing
// else: a change is a new version, a new review and a new consent from every
// account (CR-003 §3).
func TestManifestAsksForWhatTheAdapterUses(t *testing.T) {
	m := readManifest(t)
	want := map[string]string{
		"customer_write":         "EnsureCustomer, the default payment method",
		"invoice_write":          "drafts, items, finalize, pay, void",
		"coupon_write":           "the vouchers' one-off coupons (CR-001)",
		"payment_method_write":   "labels, detach",
		"checkout_session_write": "the setup session",
		"setup_intent_read":      "the setup session's SetupIntent, which checkout_session_write does not read",
		"customer_portal_write":  "the portal session",
		"event_read":             "the sync's event feed",
	}
	got := map[string]bool{}
	for _, p := range m.Permissions {
		require.NotContains(t, got, p.Permission, "listed once")
		got[p.Permission] = true
		require.Contains(t, want, p.Permission, "%s is asked for and no call needs it", p.Permission)
		require.GreaterOrEqual(t, len(p.Purpose), 20, "%s says why", p.Permission)
	}
	for permission, use := range want {
		require.True(t, got[permission], "%s is needed for %s", permission, use)
	}
}

func TestManifestIsAnOAuthAppWithoutSandboxes(t *testing.T) {
	m := readManifest(t)
	require.Equal(t, "oauth", m.StripeAPIAccessType, "the access type can never change once uploaded")
	require.Equal(t, "public", m.DistributionType)
	require.False(t, m.SandboxInstall, "CR-003 §17 point 3")
	require.Regexp(t, `^[a-z][a-z0-9]*(\.[a-z0-9-]+)+$`, m.ID)

	// Stripe refuses a name with these words.
	require.NotRegexp(t, regexp.MustCompile(`(?i)\b(stripe|app|free|paid)\b`), m.Name)

	require.NotEmpty(t, m.AllowedRedirectURIs)
	hosts := map[string]bool{}
	for _, raw := range m.AllowedRedirectURIs {
		u, err := url.Parse(raw)
		require.NoError(t, err)
		require.Equal(t, "https", u.Scheme, "Stripe refuses another scheme in live mode")
		require.Equal(t, "/integrations/connectors/stripe/callback", u.Path, "the console's callback route")
		require.Empty(t, u.RawQuery+u.Fragment, "Stripe matches the URI exactly and adds code and state to it")
		// Stripe refuses localhost and placeholder URLs in an uploaded manifest.
		require.NotContains(t, u.Host, "localhost")
		require.NotContains(t, hosts, u.Host, "one callback per console")
		hosts[u.Host] = true
	}
}

// A deployment's KAITEN_EE_STRIPE_APP_REDIRECT_URI is checked at startup
// against allowedRedirectURIs, which must therefore be the manifest's list.
func TestManifestRedirectURIsAreTheConfigOnes(t *testing.T) {
	require.Equal(t, readManifest(t).AllowedRedirectURIs, allowedRedirectURIs,
		"change api/ee/stripe-app/stripe-app.json and allowedRedirectURIs together")
}

func TestManifestIconIsA300PixelSquarePNG(t *testing.T) {
	m := readManifest(t)
	file, err := os.Open(filepath.Join(manifestDir, m.Icon))
	require.NoError(t, err)
	defer func() { _ = file.Close() }()
	config, err := png.DecodeConfig(file)
	require.NoError(t, err)
	require.Equal(t, 300, config.Width)
	require.Equal(t, 300, config.Height)
}
