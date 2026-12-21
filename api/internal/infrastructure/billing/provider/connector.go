package provider

import (
	"context"
	"errors"
	"log/slog"

	"github.com/google/uuid"
)

// A provider other than NOOP is configured through a connector: the
// organization stores its settings (credentials included) with the connector
// and activates it. ConnectorBinding ties the two, so that a provider is a
// manifest, an adapter and a binding, and nothing in billing or in the
// connector use cases names it.

// Availability reasons, as GET /billing/capabilities reports them.
const (
	UnavailableNotEntitled        = "NOT_ENTITLED"
	UnavailableVaultNotConfigured = "VAULT_NOT_CONFIGURED"
)

// Availability is whether an organization may connect a provider on this
// deployment, and why not.
type Availability struct {
	Available bool
	// Reason is empty when available, else one of the Unavailable* constants.
	Reason string
}

// Account is what a credential check learns about the provider account.
type Account struct {
	Livemode bool
}

// CredentialChecker is implemented by an adapter that can validate a
// connector's settings with a read-only call, before they are stored. The
// Ref names the organization, which a credential issued by OAuth is found by.
type CredentialChecker interface {
	CheckCredentials(ctx context.Context, ref Ref) (Account, error)
}

// AccountVerifier is implemented by an adapter that can tell whether settings
// reach the account a known provider customer lives in. A customer deleted in
// the provider still proves the account; only "no such customer" disproves it.
type AccountVerifier interface {
	SameAccount(ctx context.Context, ref Ref, externalCustomerID string) (bool, error)
}

// OAuthForgetter is implemented by an adapter whose connections can be made
// through OAuth. ForgetOAuth deletes what an organization's OAuth connection
// keeps beside the connector's settings, its tokens and its record, once the
// settings no longer describe one (CR-003 §6). It does nothing when there is
// nothing to forget, so it can run again after a failure.
type OAuthForgetter interface {
	ForgetOAuth(ctx context.Context, organizationID uuid.UUID) error
}

// ParsedSettings are a connector's stored settings as billing uses them.
type ParsedSettings struct {
	// Settings is the adapter's Ref.Settings. Never logged.
	Settings     any
	AutoFinalize bool
	InclusiveTax bool
	Livemode     bool
	// ConnectionKind is ConnectionKey or ConnectionOAuth for a connector
	// that knows both ways in (CR-003), empty for one that does not.
	ConnectionKind string
}

// The ways a connection is made, for a connector that knows more than one.
// An OAUTH connection is connected only while its record in
// organization_connector_oauth says it is not lost.
const (
	ConnectionKey   = "KEY"
	ConnectionOAuth = "OAUTH"
)

// OAuthConnection is the record of an organization's OAuth connection to a
// connector: the provider account, its mode, and whether it is lost.
type OAuthConnection struct {
	AccountID string
	Livemode  bool
	Lost      bool
}

// OAuthConnectionReader reads an organization's OAuth connection record;
// found is false when there is none.
type OAuthConnectionReader interface {
	OAuthConnection(ctx context.Context, organizationID uuid.UUID, connectorName string) (record OAuthConnection, found bool, err error)
}

// OAuthConnectionReaderFunc is a function used as an OAuthConnectionReader:
// the module that owns the record need not import this package.
type OAuthConnectionReaderFunc func(ctx context.Context, organizationID uuid.UUID, connectorName string) (OAuthConnection, bool, error)

// OAuthConnection implements OAuthConnectionReader.
func (f OAuthConnectionReaderFunc) OAuthConnection(ctx context.Context, organizationID uuid.UUID, connectorName string) (OAuthConnection, bool, error) {
	return f(ctx, organizationID, connectorName)
}

// ConnectorBinding ties a provider to the connector that configures it.
type ConnectorBinding struct {
	ConnectorName string
	// EntitlementSlug is the connector manifest's; empty means ungated.
	EntitlementSlug string
	Adapter         Adapter
	// Parse turns the stored settings into ParsedSettings.
	Parse func(stored map[string]any) (ParsedSettings, error)
	// Prepare derives the settings members the connector owns (readOnly in
	// its schema) from a settings write, before it is checked; nil when it
	// owns none.
	Prepare func(merged, stored map[string]any) map[string]any
}

// Kind is the provider the binding configures.
func (b ConnectorBinding) Kind() Kind { return b.Adapter.Kind() }

// ErrSettingsNotFound is what a SettingsReader answers when the organization
// stored no settings for the connector.
var ErrSettingsNotFound = errors.New("provider connector settings not found")

// ActivationReader answers whether an organization activated a connector.
type ActivationReader interface {
	IsActive(ctx context.Context, organizationID uuid.UUID, connectorName string) (bool, error)
}

// SettingsReader reads a connector's stored settings, unredacted: nil (and
// no error, or ErrSettingsNotFound) when there are none.
type SettingsReader interface {
	Get(ctx context.Context, organizationID uuid.UUID, connectorName string) (map[string]any, error)
}

// EntitlementChecker answers whether an organization's licence grants a
// connector's entitlement.
type EntitlementChecker interface {
	Entitled(ctx context.Context, organizationID uuid.UUID, entitlementSlug string) (bool, error)
}

// ConnectorDeps is what a connector-backed provider is resolved with.
type ConnectorDeps struct {
	Activations  ActivationReader
	Settings     SettingsReader
	Entitlements EntitlementChecker
	// VaultConfigured reports whether connector settings can be stored on
	// this deployment at all.
	VaultConfigured func() bool
	// OAuthConnections reads the record of an OAUTH connection. Without it,
	// an OAUTH connection is not connected.
	OAuthConnections OAuthConnectionReader
}

// RegisterConnector adds a provider configured through a connector. The
// organization is connected when the connector is active and its settings
// parse; entitlement gates activation and availability only, so that a
// downgrade never strands the invoices already issued through the provider.
func (s *Static) RegisterConnector(binding ConnectorBinding, deps ConnectorDeps) {
	s.connectors[binding.Adapter.Kind()] = binding.ConnectorName
	vaultConfigured := deps.VaultConfigured
	if vaultConfigured == nil {
		vaultConfigured = func() bool { return true }
	}
	s.Register(binding.Adapter, func(ctx context.Context, organizationID uuid.UUID) (*Connection, error) {
		if !vaultConfigured() {
			return nil, ErrNotConnected
		}
		active, err := deps.Activations.IsActive(ctx, organizationID, binding.ConnectorName)
		if err != nil {
			return nil, err
		}
		if !active {
			return nil, ErrNotConnected
		}
		stored, err := deps.Settings.Get(ctx, organizationID, binding.ConnectorName)
		if errors.Is(err, ErrSettingsNotFound) || (err == nil && stored == nil) {
			return nil, ErrNotConnected
		}
		if err != nil {
			return nil, err
		}
		parsed, err := binding.Parse(stored)
		if err != nil {
			// Never the payload: it holds the credentials.
			slog.WarnContext(ctx, "billing provider connector settings do not parse",
				"connector", binding.ConnectorName, "organization_id", organizationID, "error", err)
			return nil, ErrNotConnected
		}
		if parsed.ConnectionKind == ConnectionOAuth {
			if err := oauthConnected(ctx, deps.OAuthConnections, organizationID, binding.ConnectorName); err != nil {
				return nil, err
			}
		}
		return &Connection{
			Adapter:        binding.Adapter,
			Ref:            Ref{OrganizationID: organizationID, Settings: parsed.Settings},
			AutoFinalize:   parsed.AutoFinalize,
			InclusiveTax:   parsed.InclusiveTax,
			Livemode:       parsed.Livemode,
			ConnectionKind: parsed.ConnectionKind,
		}, nil
	})
	s.availability[binding.Kind()] = func(ctx context.Context, organizationID uuid.UUID) (Availability, error) {
		if !vaultConfigured() {
			return Availability{Available: false, Reason: UnavailableVaultNotConfigured}, nil
		}
		if binding.EntitlementSlug == "" || deps.Entitlements == nil {
			return Availability{Available: true, Reason: ""}, nil
		}
		entitled, err := deps.Entitlements.Entitled(ctx, organizationID, binding.EntitlementSlug)
		if err != nil {
			return Availability{}, err
		}
		if !entitled {
			return Availability{Available: false, Reason: UnavailableNotEntitled}, nil
		}
		return Availability{Available: true, Reason: ""}, nil
	}
}

// oauthConnected answers nil when an OAUTH connection's record says it
// works, ErrConnectionLost when it is lost or missing (settings written
// without their record are a connection to make again), and ErrNotConnected
// when nothing can read the record.
func oauthConnected(ctx context.Context, reader OAuthConnectionReader, organizationID uuid.UUID, connectorName string) error {
	if reader == nil {
		return ErrNotConnected
	}
	record, found, err := reader.OAuthConnection(ctx, organizationID, connectorName)
	if err != nil {
		return err
	}
	if !found || record.Lost {
		return ErrConnectionLost
	}
	return nil
}
