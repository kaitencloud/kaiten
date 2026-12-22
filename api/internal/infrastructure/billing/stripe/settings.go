package stripe

import (
	"errors"
	"fmt"
	"log/slog"
	"maps"
	"strings"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/provider"
)

// TaxBehavior is whether Kaiten's amounts exclude or include the tax Stripe
// computes or applies.
type TaxBehavior string

const (
	TaxExclusive TaxBehavior = "EXCLUSIVE"
	TaxInclusive TaxBehavior = "INCLUSIVE"
)

// ConnectionKind is how the organization's Stripe account is reached: a
// restricted key it pasted, or an OAuth authorization Stripe granted, which
// only a deployment that supplies OAuthTokens offers (CR-003). One connection
// per organization, of one kind.
type ConnectionKind string

const (
	ConnectionKey   ConnectionKind = provider.ConnectionKey
	ConnectionOAuth ConnectionKind = provider.ConnectionOAuth
)

// Settings keys, as the connector stores them (connectors/stripe declares the
// same names in its manifest; the two are asserted equal in a test).
const (
	keySecretKey      = "stripeSecretKey"
	keyAutomaticTax   = "automaticTax"
	keyTaxBehavior    = "taxBehavior"
	keyAutoFinalize   = "autoFinalize"
	keyConnectionKind = "connectionKind"
	keyLivemode       = "livemode"
	keyAccountID      = "stripeAccountId"
)

// Settings are the connector's settings as the adapter uses them. No
// credential is ever printed: String, GoString and LogValue redact them.
type Settings struct {
	// Kind is KEY for settings stored before CR-003, which have none.
	Kind ConnectionKind
	// SecretKey is the restricted key of a KEY connection.
	SecretKey string
	// AccountID is the Stripe account of an OAUTH connection (acct_…).
	AccountID string
	// Live is the stored mode of an OAUTH connection; a key carries its own.
	Live bool
	// AccessToken is a bearer for an OAUTH connection given in place of
	// Options.OAuth: the exchange sets it to check a token it has not stored
	// yet. Never stored, never parsed.
	AccessToken  string
	AutomaticTax bool
	TaxBehavior  TaxBehavior
	AutoFinalize bool
}

// Livemode reports whether the connection reaches the live account: the key's
// prefix for a KEY connection, the mode recorded at the exchange for OAUTH.
func (s Settings) Livemode() bool {
	if s.Kind == ConnectionOAuth {
		return s.Live
	}
	return strings.HasPrefix(s.SecretKey, "rk_live_")
}

func (s Settings) usable() bool {
	if s.Kind == ConnectionOAuth {
		return s.AccountID != ""
	}
	return s.SecretKey != ""
}

func (s Settings) redacted() string {
	mode := "test"
	if s.Livemode() {
		mode = "live"
	}
	credential := "key: rk_" + mode + "_[redacted]"
	if s.Kind == ConnectionOAuth {
		credential = "oauth: " + s.AccountID + " (" + mode + ")"
	}
	return fmt.Sprintf("stripe.Settings{%s, automaticTax: %t, taxBehavior: %s, autoFinalize: %t}",
		credential, s.AutomaticTax, s.TaxBehavior, s.AutoFinalize)
}

func (s Settings) String() string   { return s.redacted() }
func (s Settings) GoString() string { return s.redacted() }

// LogValue implements slog.LogValuer.
func (s Settings) LogValue() slog.Value { return slog.StringValue(s.redacted()) }

// Parse reads the stored connector settings into a provider connection's
// settings. Missing booleans and the tax behaviour take the manifest's
// defaults. A KEY connection needs its key; an OAUTH one needs its account
// and its mode, and has no key.
func Parse(stored map[string]any) (provider.ParsedSettings, error) {
	settings := Settings{AutomaticTax: false, TaxBehavior: TaxExclusive, AutoFinalize: true}
	key, _ := stored[keySecretKey].(string)
	switch kind, _ := stored[keyConnectionKind].(string); ConnectionKind(kind) {
	case "", ConnectionKey:
		if key == "" {
			return provider.ParsedSettings{}, errors.New("stripe: the secret key is missing")
		}
		settings.Kind, settings.SecretKey = ConnectionKey, key
	case ConnectionOAuth:
		if key != "" {
			return provider.ParsedSettings{}, errors.New("stripe: an OAUTH connection holds no key")
		}
		account, _ := stored[keyAccountID].(string)
		live, isBool := stored[keyLivemode].(bool)
		if !strings.HasPrefix(account, "acct_") || !isBool {
			return provider.ParsedSettings{}, errors.New("stripe: an OAUTH connection without its account or its mode")
		}
		settings.Kind, settings.AccountID, settings.Live = ConnectionOAuth, account, live
	default:
		return provider.ParsedSettings{}, errors.New("stripe: connectionKind is neither KEY nor OAUTH")
	}
	if v, ok := stored[keyAutomaticTax]; ok {
		b, ok := v.(bool)
		if !ok {
			return provider.ParsedSettings{}, errors.New("stripe: automaticTax is not a boolean")
		}
		settings.AutomaticTax = b
	}
	if v, ok := stored[keyAutoFinalize]; ok {
		b, ok := v.(bool)
		if !ok {
			return provider.ParsedSettings{}, errors.New("stripe: autoFinalize is not a boolean")
		}
		settings.AutoFinalize = b
	}
	if v, ok := stored[keyTaxBehavior]; ok {
		s, _ := v.(string)
		switch TaxBehavior(s) {
		case TaxExclusive, TaxInclusive:
			settings.TaxBehavior = TaxBehavior(s)
		default:
			return provider.ParsedSettings{}, errors.New("stripe: taxBehavior is neither EXCLUSIVE nor INCLUSIVE")
		}
	}
	return provider.ParsedSettings{
		Settings: &settings, AutoFinalize: settings.AutoFinalize,
		InclusiveTax: settings.TaxBehavior == TaxInclusive, Livemode: settings.Livemode(),
		ConnectionKind: string(settings.Kind),
	}, nil
}

// Prepare sets the settings members Kaiten owns before a settings write is
// validated (CR-003 §3). The connectors module has already dropped the
// body's values for them and carried the stored ones. A write that holds a
// key makes the connection KEY and forgets what an OAUTH connection had
// recorded; any other write keeps the stored kind. An empty key is no key:
// on an OAUTH connection nothing is stored to merge it with. Only the
// exchange makes a connection OAUTH, and it does not go through here.
func Prepare(merged, _ map[string]any) map[string]any {
	out := maps.Clone(merged)
	switch key, present := out[keySecretKey]; {
	case !present:
	case key == nil || key == "":
		delete(out, keySecretKey)
	default: // a malformed key is still a KEY write, which the schema refuses
		out[keyConnectionKind] = string(ConnectionKey)
		delete(out, keyLivemode)
		delete(out, keyAccountID)
	}
	return out
}

// settingsOf is the adapter's settings from a provider Ref.
func settingsOf(settings any) (*Settings, error) {
	switch s := settings.(type) {
	case *Settings:
		if s != nil && s.usable() {
			return s, nil
		}
	case Settings:
		if s.usable() {
			return &s, nil
		}
	}
	return nil, &provider.Error{
		Class: provider.ClassNotConnected, Code: "settings_missing", Param: "", RequestID: "",
		Message: "the Stripe connector has no usable settings",
	}
}
