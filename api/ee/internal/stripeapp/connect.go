package stripeapp

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"io"
	"log/slog"
	"net/url"
	"strings"
	"time"

	"github.com/google/uuid"

	billingstripe "github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/stripe"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/connectorhooks"
	"github.com/kaitencloud/kaiten/api/internal/modules/connectors/common"
	connectorschema "github.com/kaitencloud/kaiten/api/internal/modules/connectors/schema"
	connectorstripe "github.com/kaitencloud/kaiten/api/internal/modules/connectors/stripe"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// The use cases, the prefix of their codes (CR-003 §12).
const (
	opAuthorize = "CreateConnectorAuthorization"
	opExchange  = "ExchangeConnectorAuthorization"
)

// stateLifetime is how long an authorization's state can be exchanged.
const stateLifetime = 10 * time.Minute

// Authorization is where "Connect Stripe" sends the user, and until when.
type Authorization struct {
	AuthorizeURL string    `json:"authorizeUrl"`
	ExpiresAt    time.Time `json:"expiresAt"`
}

// core is what the connection needs of Core's connectors facade.
type core interface {
	CheckActivation(ctx context.Context, cl caller.OrganizationCaller, name string) error
	VerifyCredential(ctx context.Context, cl caller.OrganizationCaller, name string, settings any) error
	ActivateWithSettings(ctx context.Context, cl caller.OrganizationCaller, name string, settings map[string]any) error
	GetState(ctx context.Context, cl caller.OrganizationCaller, name string) (*connectorschema.ConnectorState, error)
}

// authState is an authorization's state as stored: its digest, never the
// state itself.
type authState struct {
	Digest         []byte
	OrganizationID uuid.UUID
	UserID         uuid.UUID
	Connector      string
	Livemode       bool
	ExpiresAt      time.Time
	UsedAt         *time.Time
}

// oauthRecord is a connection's record, as the exchange reads it.
type oauthRecord struct {
	AccountID string
	Livemode  bool
	Lost      bool
}

// connections is the connection's database side.
type connections interface {
	Transact(ctx context.Context, fn func(ctx context.Context) error) error
	// CreateState stores a state, clearing the organization's expired ones.
	CreateState(ctx context.Context, state authState, now time.Time) error
	// LockState reads a state and locks it until the transaction ends.
	LockState(ctx context.Context, digest []byte) (state authState, found bool, err error)
	SpendState(ctx context.Context, digest []byte, now time.Time) error
	Record(ctx context.Context, organizationID uuid.UUID, connector string) (rec oauthRecord, found bool, err error)
	OtherOrganizationOnAccount(ctx context.Context, organizationID uuid.UUID, connector, accountID string, livemode bool) (bool, error)
	UpsertRecord(ctx context.Context, organizationID uuid.UUID, connector, accountID string, livemode bool, userID uuid.UUID, now time.Time) error
	Activated(ctx context.Context, organizationID uuid.UUID, connector string) (bool, error)
	AnnounceConnected(ctx context.Context, organizationID uuid.UUID, connector string, livemode bool) error
}

// settingsStore is the connectors' settings in Vault.
type settingsStore interface {
	Get(ctx context.Context, organizationID uuid.UUID, connector string) (map[string]any, error)
	Replace(ctx context.Context, organizationID uuid.UUID, connector string, settings map[string]any) error
}

// Connector makes the Stripe connector's OAuth connections (CR-003 §4): the
// authorization that sends the user to Stripe with a single-use state, and
// the exchange of the code Stripe sends back.
type Connector struct {
	cfg         Config
	core        func() core
	connections connections
	settings    settingsStore
	vault       tokenVault
	api         oauthAPI
	now         func() time.Time
	random      io.Reader
	// bind is where Bind puts the facade; nil in tests, which set core.
	bind *facade
}

// Authorize answers the install link for the requested mode, with a new
// state bound to the organization, the user and the connector. Nothing about
// the connection changes. What activating would refuse, the organization's
// active-connector limit included, is refused here, before anyone is sent to
// Stripe.
func (c *Connector) Authorize(ctx context.Context, cl caller.OrganizationCaller, connectorName string, livemode bool) (Authorization, error) {
	name, err := c.offered(opAuthorize, connectorName)
	if err != nil {
		return Authorization{}, err
	}
	if !c.cfg.mode(livemode).offered() {
		return Authorization{}, notOffered(opAuthorize)
	}
	if err := underOperation(c.core().CheckActivation(ctx, cl, name), opAuthorize); err != nil {
		return Authorization{}, err
	}
	raw := make([]byte, 32)
	if _, err := io.ReadFull(c.random, raw); err != nil {
		return Authorization{}, err
	}
	state := base64.RawURLEncoding.EncodeToString(raw)
	now := c.now()
	expires := now.Add(stateLifetime)
	err = c.connections.Transact(ctx, func(ctx context.Context) error {
		return c.connections.CreateState(ctx, authState{
			Digest: digest(state), OrganizationID: cl.OrganizationID(), UserID: cl.UserID(),
			Connector: name, Livemode: livemode, ExpiresAt: expires,
		}, now)
	})
	if err != nil {
		return Authorization{}, err
	}
	link, err := c.installURL(livemode, state)
	if err != nil {
		return Authorization{}, err
	}
	return Authorization{AuthorizeURL: link, ExpiresAt: expires}, nil
}

// Exchange trades the code for a connection: the state is checked and
// locked, the code exchanged, the credential and the account checked, then
// the tokens, the settings, the record and the activation are written.
//
// Once Stripe accepted the code, it is spent: any refusal after that spends
// the state too. Before, an unreachable Stripe leaves the state usable.
func (c *Connector) Exchange(ctx context.Context, cl caller.OrganizationCaller, connectorName, code, state string) (*connectorschema.ConnectorState, error) {
	name, err := c.offered(opExchange, connectorName)
	if err != nil {
		return nil, err
	}
	if err := underOperation(c.core().CheckActivation(ctx, cl, name), opExchange); err != nil {
		return nil, err
	}
	org, key := cl.OrganizationID(), digest(state)
	var refusal error // decided inside, answered once the transaction committed
	var record oauthRecord
	err = c.connections.Transact(ctx, func(ctx context.Context) error {
		st, found, err := c.connections.LockState(ctx, key)
		if err != nil {
			return err
		}
		now := c.now()
		if !found || st.UsedAt != nil || !now.Before(st.ExpiresAt) ||
			st.OrganizationID != org || st.UserID != cl.UserID() || st.Connector != name {
			refusal = stateInvalid()
			return nil
		}
		if !c.cfg.mode(st.Livemode).offered() {
			refusal = notOffered(opExchange)
			return nil
		}
		spend := func(err error) error {
			refusal = err
			return c.connections.SpendState(ctx, key, now)
		}

		appKey, err := c.cfg.key(st.Livemode)
		if err != nil {
			slog.ErrorContext(ctx, "stripe app: the key of the requested mode cannot be read", "livemode", st.Livemode, "error", err)
			return providerUnavailable()
		}
		issued, err := c.api.exchange(ctx, appKey, code)
		var refused *errRefused
		var keyRefused *errKeyRefused
		switch {
		case errors.As(err, &refused):
			return spend(codeRejected(refused.code, refused.requestID))
		case errors.As(err, &keyRefused):
			slog.ErrorContext(ctx, "stripe app: Stripe refused the app's key", "livemode", st.Livemode, "error", keyRefused)
			return providerUnavailable()
		case err != nil:
			return providerUnavailable()
		}

		// The code is spent at Stripe from here on.
		if issued.Livemode != st.Livemode || !strings.HasPrefix(issued.StripeUserID, "acct_") {
			slog.ErrorContext(ctx, "stripe app: the exchange answered another mode than its link's; check the install links",
				"requested_livemode", st.Livemode, "answered_livemode", issued.Livemode)
			return spend(codeRejected("mode_mismatch", ""))
		}
		previous, hadRecord, err := c.connections.Record(ctx, org, name)
		if err != nil {
			return err
		}
		if hadRecord && previous.AccountID != issued.StripeUserID {
			return spend(accountChanged())
		}
		credential := &billingstripe.Settings{
			Kind: billingstripe.ConnectionOAuth, AccountID: issued.StripeUserID, Live: issued.Livemode,
			AccessToken: issued.AccessToken, TaxBehavior: billingstripe.TaxExclusive, AutoFinalize: true,
		}
		if err := c.core().VerifyCredential(ctx, cl, name, credential); err != nil {
			// Core refuses the credential with no code: answered under the
			// exchange's own. A scope refusal comes with its code.
			var refused *connectorhooks.CredentialRefusal
			if errors.As(err, &refused) {
				return spend(credentialRefused(refused))
			}
			var apiErr *kaitenerrors.Error
			if errors.As(err, &apiErr) {
				return spend(err)
			}
			return err
		}
		taken, err := c.connections.OtherOrganizationOnAccount(ctx, org, name, issued.StripeUserID, issued.Livemode)
		if err != nil {
			return err
		}
		if taken {
			return spend(accountInUse())
		}

		// The tokens first, then the settings replacing the key's, then the
		// record, the state and the activation in this transaction.
		if err := c.vault.Write(ctx, org, tokenSet{
			AccessToken: issued.AccessToken, RefreshToken: issued.RefreshToken, AccessTokenExpiresAt: now.Add(accessTokenLifetime),
		}); err != nil {
			slog.ErrorContext(ctx, "stripe app: the tokens of a new connection could not be saved", "organization_id", org, "error", err)
			return spend(storageUnavailable())
		}
		settings, err := c.oauthSettings(ctx, org, name, issued)
		if err != nil {
			return err
		}
		if err := c.settings.Replace(ctx, org, name, settings); err != nil {
			slog.ErrorContext(ctx, "stripe app: the settings of a new connection could not be saved", "organization_id", org, "error", err)
			return spend(storageUnavailable())
		}
		wasActivated, err := c.connections.Activated(ctx, org, name)
		if err != nil {
			return err
		}
		if err := c.connections.UpsertRecord(ctx, org, name, issued.StripeUserID, issued.Livemode, cl.UserID(), now); err != nil {
			return err
		}
		if err := c.connections.SpendState(ctx, key, now); err != nil {
			return err
		}
		if err := c.core().ActivateWithSettings(ctx, cl, name, settings); err != nil {
			return underOperation(err, opExchange)
		}
		// Activating announced connected if it activated. A connection
		// already activated and lost is connected again: say so too.
		if wasActivated && hadRecord && previous.Lost {
			if err := c.connections.AnnounceConnected(ctx, org, name, issued.Livemode); err != nil {
				return err
			}
		}
		record = oauthRecord{AccountID: issued.StripeUserID, Livemode: issued.Livemode}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if refusal != nil {
		return nil, refusal
	}
	connected, err := c.core().GetState(ctx, cl, name)
	if err != nil {
		// Connected all the same: the console reads the state again.
		slog.WarnContext(ctx, "stripe app: connected, and the connector state could not be read back", "error", err)
		return &connectorschema.ConnectorState{
			ConnectorName: name, Available: true, Entitled: true, Activated: true,
			OAuth: &connectorschema.ConnectorOAuth{Status: "ACTIVE", AccountID: record.AccountID, Livemode: record.Livemode, ConnectedAt: c.now()},
		}, nil
	}
	return connected, nil
}

// offered is the normalized connector name, when it is the one that has an
// OAuth connection.
func (c *Connector) offered(operation, connectorName string) (string, error) {
	name, err := common.ValidateConnectorName(connectorName, operation+".InvalidConnectorName")
	if err != nil {
		return "", err
	}
	if name != connectorstripe.Name {
		return "", notOffered(operation)
	}
	return name, nil
}

// oauthSettings are the settings of the new connection: the options kept
// from the connector's current settings, no key.
func (c *Connector) oauthSettings(ctx context.Context, org uuid.UUID, name string, issued grant) (map[string]any, error) {
	current, err := c.settings.Get(ctx, org, name)
	if err != nil {
		return nil, err
	}
	settings := map[string]any{
		connectorstripe.SettingConnectionKind: connectorstripe.ConnectionOAuth,
		connectorstripe.SettingLivemode:       issued.Livemode,
		connectorstripe.SettingAccountID:      issued.StripeUserID,
	}
	for _, option := range []string{connectorstripe.SettingAutomaticTax, connectorstripe.SettingTaxBehavior, connectorstripe.SettingAutoFinalize} {
		if value, ok := current[option]; ok {
			settings[option] = value
		}
	}
	return settings, nil
}

func (c *Connector) installURL(livemode bool, state string) (string, error) {
	u, err := url.Parse(c.cfg.mode(livemode).InstallURL)
	if err != nil {
		return "", err
	}
	query := u.Query()
	query.Set("redirect_uri", c.cfg.RedirectURI)
	query.Set("state", state)
	u.RawQuery = query.Encode()
	return u.String(), nil
}

func digest(state string) []byte {
	sum := sha256.Sum256([]byte(state))
	return sum[:]
}

// newRandom is where states come from.
func newRandom() io.Reader { return rand.Reader }

// underOperation answers a refusal of the activation under the operation's
// own prefix: a use case never answers under another's (Appendix A).
func underOperation(err error, operation string) error {
	var apiErr *kaitenerrors.Error
	if !errors.As(err, &apiErr) {
		return err
	}
	rest, ok := strings.CutPrefix(apiErr.Code, "ActivateConnector.")
	if !ok {
		return err
	}
	renamed := *apiErr
	renamed.Code = operation + "." + rest
	return &renamed
}

func notOffered(operation string) error {
	return kaitenerrors.UnprocessableEntity(operation+".OAuthNotOffered",
		"this deployment does not offer to connect this connector through OAuth in that mode")
}

func stateInvalid() error {
	return kaitenerrors.UnprocessableEntityWithErrors(opExchange+".StateInvalid",
		"the authorization is unknown, used or expired: start the connection again",
		&kaitenerrors.ErrorDetail{Message: "state", Location: "body.state", Value: nil})
}

func codeRejected(providerCode, requestID string) error {
	return kaitenerrors.UnprocessableEntityWithErrors(opExchange+".CodeRejected",
		"Stripe refused the authorization code: start the connection again",
		&kaitenerrors.ErrorDetail{Message: "provider error", Location: "body.code", Value: map[string]string{
			"providerCode": providerCode, "providerRequestId": requestID,
		}})
}

func accountChanged() error {
	return kaitenerrors.Conflict(opExchange+".AccountChanged",
		"the Stripe account just connected is not the one, in the same mode, this organization's customers live in")
}

func accountInUse() error {
	return kaitenerrors.Conflict(opExchange+".AccountInUse",
		"another organization is connected to this Stripe account in this mode")
}

func providerUnavailable() error {
	return kaitenerrors.Unavailable(opExchange+".ProviderUnavailable",
		"Stripe could not be reached to complete the connection; retry in a moment").WithRetryAfter(30 * time.Second)
}

func storageUnavailable() error {
	return kaitenerrors.Unavailable(opExchange+".StorageUnavailable",
		"the connection could not be saved: start it again in a moment")
}

// credentialRefused answers Core's refusal of the credential Stripe issued,
// under the exchange's codes: the provider refused it, could not be reached
// to check it, or it reaches another account than the customers'.
func credentialRefused(r *connectorhooks.CredentialRefusal) error {
	switch r.Reason {
	case connectorhooks.CredentialRejected:
		return kaitenerrors.UnprocessableEntityWithErrors(opExchange+".CredentialsRejected",
			"the payment provider refused the credentials: "+r.ProviderMessage,
			&kaitenerrors.ErrorDetail{Message: "provider error", Location: "body.code", Value: map[string]string{
				"providerCode": r.ProviderCode, "providerRequestId": r.ProviderRequestID,
			}})
	case connectorhooks.CredentialAccountChanged:
		return kaitenerrors.Conflict(opExchange+".AccountChanged",
			"the account just connected is not the one, in the same mode, this organization's customers live in")
	default:
		return kaitenerrors.Unavailable(opExchange+".ProviderUnavailable",
			"the payment provider could not be reached to check the credentials; retry in a moment").WithRetryAfter(30 * time.Second)
	}
}
