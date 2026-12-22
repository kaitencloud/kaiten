// Package stripe is Kaiten's built-in billing connector: the organization's
// Stripe account, which issues, presents and collects the invoices Kaiten
// composes (invoice push).
//
// This package is the connector's declaration only: its name, its version and
// the settings an organization stores. It imports no Stripe code; the adapter
// that talks to Stripe is infrastructure/billing/stripe, the only place
// stripe-go may be imported, and billing binds the two.
package stripe

import (
	"github.com/kaitencloud/kaiten/api/internal/builtinconnectors"
	"github.com/kaitencloud/kaiten/api/pkg/dogfooding"
)

// Name is the connector's stable identifier. Connector names are reverse-DNS
// under kaiten. (common.ValidateConnectorName), so "the stripe connector" of
// the specification registers under this one; the settings live at the Vault
// path derived from it, and the console maps its route id "stripe" to it.
const Name = "kaiten.integration.billing.stripe"

// Version is what the manifest registers: what an operator reads to tell which
// build of the connector a deployment runs.
const Version = "1.0.0"

// Settings keys, as the organization stores them.
const (
	SettingSecretKey      = "stripeSecretKey"
	SettingAutomaticTax   = "automaticTax"
	SettingTaxBehavior    = "taxBehavior"
	SettingAutoFinalize   = "autoFinalize"
	SettingConnectionKind = "connectionKind"
	SettingLivemode       = "livemode"
	SettingAccountID      = "stripeAccountId"
)

// The connection kinds (CR-003). OAUTH connections are made by the Cloud
// edition's exchange, never by a settings write.
const (
	ConnectionKey   = "KEY"
	ConnectionOAuth = "OAUTH"
)

// Manifest is what this connector declares about itself at startup.
//
// The secret key is a restricted key (rk_), writeOnly so that it is never read
// back. Its description names the permissions it needs as the rows of the form
// where Stripe creates a restricted key: that form has no row for invoice items.
// Activation is gated on the connector-stripe entitlement, which a deployment
// with no licensing authority (self-hosted) always grants.
//
// The connection kind, its mode and its account are readOnly: the server
// writes them, and a settings write cannot (CR-003 §3). A KEY connection, and
// settings stored before the kind existed, need the key; an OAUTH connection
// holds none.
func Manifest() builtinconnectors.Manifest {
	slug := dogfooding.ConnectorStripeEntitlementSlug

	return builtinconnectors.Manifest{
		Name:            Name,
		Version:         Version,
		EntitlementSlug: &slug,
		SettingsSchema: map[string]any{
			"$schema":              "https://json-schema.org/draft/2020-12/schema",
			"type":                 "object",
			"additionalProperties": false,
			"if": map[string]any{
				"required":   []any{SettingConnectionKind},
				"properties": map[string]any{SettingConnectionKind: map[string]any{"const": ConnectionOAuth}},
			},
			"then": map[string]any{
				"required": []any{SettingLivemode, SettingAccountID},
				"not":      map[string]any{"required": []any{SettingSecretKey}},
			},
			"else": map[string]any{"required": []any{SettingSecretKey}},
			"properties": map[string]any{
				SettingConnectionKind: map[string]any{
					"type":        "string",
					"enum":        []any{ConnectionKey, ConnectionOAuth},
					"readOnly":    true,
					"description": "How the Stripe account is connected: a restricted key (KEY) or an OAuth authorization Stripe granted (OAUTH, where the deployment offers one). Set by Kaiten",
				},
				SettingLivemode: map[string]any{
					"type":        "boolean",
					"readOnly":    true,
					"description": "OAUTH: whether the connection reaches the live account. A key's mode is its prefix",
				},
				SettingAccountID: map[string]any{
					"type":        "string",
					"pattern":     "^acct_[A-Za-z0-9]+$",
					"readOnly":    true,
					"description": "OAUTH: the connected Stripe account",
				},
				SettingSecretKey: map[string]any{
					"type":        "string",
					"writeOnly":   true,
					"pattern":     "^rk_(live|test)_[A-Za-z0-9]+$",
					"description": "A restricted key of the Stripe account (rk_live_… or rk_test_…), with write access to Customers, Invoices, Coupons, Payment methods, Checkout Sessions and the Customer portal, and read access to Events",
				},
				SettingAutomaticTax: map[string]any{
					"type":        "boolean",
					"default":     false,
					"description": "Let Stripe Tax compute the tax of every invoice",
				},
				SettingTaxBehavior: map[string]any{
					"type":        "string",
					"enum":        []any{"EXCLUSIVE", "INCLUSIVE"},
					"default":     "EXCLUSIVE",
					"description": "Whether Kaiten's amounts exclude or include the tax",
				},
				SettingAutoFinalize: map[string]any{
					"type":        "boolean",
					"default":     true,
					"description": "Finalize each invoice at once; false leaves it as a Stripe draft for review",
				},
			},
		},
	}
}
