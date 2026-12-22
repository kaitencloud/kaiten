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

// putBackTimeout bounds what a failed exchange does once its request may be
// gone: putting back what it wrote outside the database, and spending the
// state.
const putBackTimeout = 10 * time.Second

// exchangeTimeout bounds an exchange's transaction, which no longer ends
// with its request once the code is sent. It is well above what the steps'
// own bounds add up to (the calls to Stripe and Vault, each bounded, and the
// put-back), so that it does not expire during a statement: that would end
// the database session, and with it the locks the put-back is under.
const exchangeTimeout = 5 * time.Minute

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
	// LockRefresh takes the token store's refresh lock on the organization's
	// connection until the transaction ends: no refresh writes its pair over
	// the one the exchange writes. errLockTimeout when it is not obtained in
	// time, which aborts the transaction.
	LockRefresh(ctx context.Context, organizationID uuid.UUID, connector string) error
	Record(ctx context.Context, organizationID uuid.UUID, connector string) (rec oauthRecord, found bool, err error)
	OtherOrganizationOnAccount(ctx context.Context, organizationID uuid.UUID, connector, accountID string, livemode bool) (bool, error)
	UpsertRecord(ctx context.Context, organizationID uuid.UUID, connector, accountID string, livemode bool, userID uuid.UUID, now time.Time) error
	Activated(ctx context.Context, organizationID uuid.UUID, connector string) (bool, error)
	AnnounceConnected(ctx context.Context, organizationID uuid.UUID, connector string, livemode bool) error
}

// settingsStore is the connectors' settings in Vault.
type settingsStore interface {
	// Get answers the settings; none stored reads as empty.
	Get(ctx context.Context, organizationID uuid.UUID, connector string) (map[string]any, error)
	Replace(ctx context.Context, organizationID uuid.UUID, connector string, settings map[string]any) error
	// Delete deletes the settings; none is no error.
	Delete(ctx context.Context, organizationID uuid.UUID, connector string) error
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
	// Nobody is sent to install the app for an exchange that cannot run.
	if _, err := c.cfg.key(livemode); err != nil {
		slog.ErrorContext(ctx, "stripe app: the key of the requested mode cannot be read", "livemode", livemode, "error", err)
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

// exchangeWrites is what an exchange wrote outside the database, and what
// was there before, for a failed exchange to put back.
type exchangeWrites struct {
	settings  map[string]any // the connector's settings before; empty for none
	tokens    tokenSet       // the token set before, when hadTokens
	hadTokens bool
	// keepTokens keeps the new pair (issued) whatever happens: the
	// connection it replaces is ACTIVE on the same account and mode, and
	// Stripe retires that connection's pair when it issues this one. Putting
	// the old pair back, or leaving it when the exchange fails before it
	// writes the new one, would leave the record pointing to a dead refresh
	// token, lost at the next refresh; the new pair keeps the connection
	// working. Were the old pair still good, the new one reaches the same
	// account in the same mode all the same.
	keepTokens bool
	issued     tokenSet // the pair Stripe issued, once it did
	// Set before each write is tried: a write that failed may have happened.
	tokensWritten, settingsWritten bool
	// tokensSaved is the new pair's write answered.
	tokensSaved bool
}

// exchangeRun is what one exchange decided and wrote, as its transaction
// leaves it.
type exchangeRun struct {
	refusal   error // decided inside, answered once the transaction committed
	record    oauthRecord
	written   exchangeWrites
	codeSpent bool
}

// Exchange trades the code for a connection: the state is checked and
// locked, the refresh lock taken, the settings, the token set and the record
// it replaces read, the code exchanged, the credential and the account
// checked, then the tokens, the settings, the record and the activation are
// written.
//
// Before Stripe accepted the code, an unreachable Stripe (ProviderUnavailable),
// a refresh lock not obtained in time or what the connection replaces not
// read (StorageUnavailable) leaves the state, and the code, usable: the same
// code can be sent again. Once Stripe accepted it, the code is spent, and so
// is the state, whatever comes next: a refusal spends it in the exchange's
// transaction, and a failure that rolls that transaction back spends it in
// one of its own.
//
// The request is the exchange's until the code is sent: cancelled before,
// nothing is sent. From the send on, the exchange finishes on its own,
// bounded by exchangeTimeout, its transaction and its commit included:
// Stripe spends the code whatever the request does, and a request cancelled
// during a statement would end the database session (pgx closes the
// connection), so the refresh lock and the state's row lock with it, before
// the put-back.
//
// The tokens and the settings live in Vault, which the transaction does not
// cover. An exchange that fails after writing them, its activation refused or
// the database failing, puts back what was there (the settings of a key, of
// the connection replaced, or none; the token set of the connection
// replaced, or none), so that nothing is left half written.
// It does so inside its transaction, before it ends, so under the refresh
// lock and the state's row lock still: no refresh and no other exchange reads
// what it wrote, or writes over what it puts back. The new pair stays when
// the connection replaced is ACTIVE on the same account and mode, and is
// written when the exchange failed before it wrote it: Stripe retired the
// old pair when it issued the new one (keepTokens).
//
// Nothing is put back once the transaction's function returned: a commit
// that fails may have reached PostgreSQL, its answer lost, and the
// connection be committed. Putting back then would delete the tokens of a
// committed connection, which reads as lost at the next call with no way to
// tell. Leaving what was written is the safer side: committed, the
// connection works; not committed, Vault holds OAUTH settings and a pair no
// record points to, which reads as not connected, a new connection mends,
// and the next settings write or deletion forgets.
func (c *Connector) Exchange(ctx context.Context, cl caller.OrganizationCaller, connectorName, code, state string) (*connectorschema.ConnectorState, error) {
	name, err := c.offered(opExchange, connectorName)
	if err != nil {
		return nil, err
	}
	if err := underOperation(c.core().CheckActivation(ctx, cl, name), opExchange); err != nil {
		return nil, err
	}
	org, key := cl.OrganizationID(), digest(state)
	work, cancel := context.WithTimeout(context.WithoutCancel(ctx), exchangeTimeout)
	defer cancel()
	var run exchangeRun
	err = c.connections.Transact(work, func(tx context.Context) error {
		err := c.exchangeTx(ctx, tx, cl, name, code, key, &run)
		if err != nil || run.refusal != nil {
			// Before the transaction ends, so under its locks still.
			c.putBack(tx, org, name, run.written)
		}
		return err
	})
	if err != nil && run.codeSpent {
		// A rollback, or a commit that may not have happened, gave the
		// state back; the code it was for is spent. The request may be
		// gone: this must happen all the same.
		after, cancel := context.WithTimeout(context.WithoutCancel(ctx), putBackTimeout)
		c.spendState(after, key)
		cancel()
	}
	if err != nil {
		return nil, err
	}
	if run.refusal != nil {
		return nil, run.refusal
	}
	connected, err := c.core().GetState(ctx, cl, name)
	if err != nil {
		// Connected all the same: the console reads the state again.
		slog.WarnContext(ctx, "stripe app: connected, and the connector state could not be read back", "error", err)
		return &connectorschema.ConnectorState{
			ConnectorName: name, Available: true, Entitled: true, Activated: true,
			OAuth: &connectorschema.ConnectorOAuth{Status: "ACTIVE", AccountID: run.record.AccountID, Livemode: run.record.Livemode, ConnectedAt: c.now()},
		}, nil
	}
	return connected, nil
}

// exchangeTx is the exchange's transaction: what it decides goes in run,
// and an error rolls it back. tx is the transaction's context, which the
// request's cancellation does not reach; until the code is sent, the
// exchange runs on pre, the same ended with the request.
func (c *Connector) exchangeTx(request, tx context.Context, cl caller.OrganizationCaller, name, code string, key []byte, run *exchangeRun) error {
	pre, stop := context.WithCancelCause(tx)
	defer stop(nil)
	unwatch := context.AfterFunc(request, func() { stop(context.Cause(request)) })
	defer unwatch()

	org := cl.OrganizationID()
	st, found, err := c.connections.LockState(pre, key)
	if err != nil {
		return err
	}
	now := c.now()
	if !found || st.UsedAt != nil || !now.Before(st.ExpiresAt) ||
		st.OrganizationID != org || st.UserID != cl.UserID() || st.Connector != name {
		run.refusal = stateInvalid()
		return nil
	}
	if !c.cfg.mode(st.Livemode).offered() {
		run.refusal = notOffered(opExchange)
		return nil
	}
	// A refusal once Stripe answered the code, which spends the state.
	spend := func(err error) error {
		run.refusal = err
		return c.connections.SpendState(tx, key, now)
	}

	appKey, err := c.cfg.key(st.Livemode)
	if err != nil {
		slog.ErrorContext(pre, "stripe app: the key of the requested mode cannot be read", "livemode", st.Livemode, "error", err)
		return providerUnavailable()
	}
	// Under the refresh lock from here on, taken before the code is sent: a
	// refresh in flight of the previous grant saves its pair first, and the
	// record read below is the one it left (a loss it found included). A
	// lock not obtained in time aborts the transaction before Stripe saw the
	// code, so the state and the code both stay usable and a retry can
	// succeed.
	if err := c.connections.LockRefresh(pre, org, name); err != nil {
		if errors.Is(err, errLockTimeout) {
			slog.WarnContext(pre, "stripe app: the refresh lock was not obtained for a new connection", "organization_id", org)
			return storageUnavailable()
		}
		return err
	}
	// What the new connection replaces, read before the code is sent, for a
	// failure to put it back or to keep the pair Stripe issues, and under
	// the lock, so that no refresh replaces the token set read, and no other
	// exchange the record. Unread, the code is not sent: the transaction is
	// aborted, and the state and the code stay usable.
	current, err := c.settings.Get(pre, org, name)
	if err != nil {
		slog.ErrorContext(pre, "stripe app: the connector's settings could not be read", "organization_id", org, "error", err)
		return storageUnavailable()
	}
	prior, hadTokens, err := c.vault.Read(pre, org)
	if err != nil {
		slog.ErrorContext(pre, "stripe app: the token set could not be read", "organization_id", org, "error", err)
		return storageUnavailable()
	}
	previous, hadRecord, err := c.connections.Record(pre, org, name)
	if err != nil {
		slog.ErrorContext(pre, "stripe app: the connection record could not be read", "organization_id", org, "error", err)
		return storageUnavailable()
	}
	run.written.settings, run.written.tokens, run.written.hadTokens = current, prior, hadTokens

	// The request gone, nothing is sent (asked of the request itself: pre
	// hears of it a moment later). From the send on, everything runs on tx:
	// Stripe spends the code whatever the request does.
	if err := context.Cause(request); err != nil {
		return err
	}
	issued, err := c.api.exchange(tx, appKey, code)
	var refused *errRefused
	var keyRefused *errKeyRefused
	switch {
	case errors.As(err, &refused):
		return spend(codeRejected(refused.code, refused.requestID))
	case errors.As(err, &keyRefused):
		slog.ErrorContext(tx, "stripe app: Stripe refused the app's key", "livemode", st.Livemode, "error", keyRefused)
		return providerUnavailable()
	case err != nil:
		return providerUnavailable()
	}

	// The code is spent at Stripe from here on. A re-authorization of the
	// connection still ACTIVE on this account and mode retired its pair at
	// Stripe: the new one stays, and is written by the put-back when the
	// exchange fails before it writes it.
	run.codeSpent = true
	run.written.issued = tokenSet{
		AccessToken: issued.AccessToken, RefreshToken: issued.RefreshToken, AccessTokenExpiresAt: now.Add(accessTokenLifetime),
	}
	run.written.keepTokens = hadRecord && !previous.Lost &&
		previous.AccountID == issued.StripeUserID && previous.Livemode == issued.Livemode
	if issued.Livemode != st.Livemode || !strings.HasPrefix(issued.StripeUserID, "acct_") {
		slog.ErrorContext(tx, "stripe app: the exchange answered another mode than its link's; check the install links",
			"requested_livemode", st.Livemode, "answered_livemode", issued.Livemode)
		return spend(codeRejected("mode_mismatch", ""))
	}
	if hadRecord && previous.AccountID != issued.StripeUserID {
		return spend(accountChanged())
	}
	credential := &billingstripe.Settings{
		Kind: billingstripe.ConnectionOAuth, AccountID: issued.StripeUserID, Live: issued.Livemode,
		AccessToken: issued.AccessToken, TaxBehavior: billingstripe.TaxExclusive, AutoFinalize: true,
	}
	if err := c.core().VerifyCredential(tx, cl, name, credential); err != nil {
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
	taken, err := c.connections.OtherOrganizationOnAccount(tx, org, name, issued.StripeUserID, issued.Livemode)
	if err != nil {
		return err
	}
	if taken {
		return spend(accountInUse())
	}

	// The tokens first, then the settings replacing the key's, then the
	// record, the state and the activation in this transaction.
	run.written.tokensWritten = true
	if err := c.vault.Write(tx, org, run.written.issued); err != nil {
		slog.ErrorContext(tx, "stripe app: the tokens of a new connection could not be saved", "organization_id", org, "error", err)
		return spend(storageUnavailable())
	}
	run.written.tokensSaved = true
	settings := oauthSettings(current, issued)
	run.written.settingsWritten = true
	if err := c.settings.Replace(tx, org, name, settings); err != nil {
		slog.ErrorContext(tx, "stripe app: the settings of a new connection could not be saved", "organization_id", org, "error", err)
		return spend(storageUnavailable())
	}
	wasActivated, err := c.connections.Activated(tx, org, name)
	if err != nil {
		return err
	}
	if err := c.connections.UpsertRecord(tx, org, name, issued.StripeUserID, issued.Livemode, cl.UserID(), now); err != nil {
		return err
	}
	if err := c.connections.SpendState(tx, key, now); err != nil {
		return err
	}
	if err := c.core().ActivateWithSettings(tx, cl, name, settings); err != nil {
		return underOperation(err, opExchange)
	}
	// Activating announced connected if it activated. A connection already
	// activated and lost is connected again: say so too.
	if wasActivated && hadRecord && previous.Lost {
		if err := c.connections.AnnounceConnected(tx, org, name, issued.Livemode); err != nil {
			return err
		}
	}
	run.record = oauthRecord{AccountID: issued.StripeUserID, Livemode: issued.Livemode}
	return nil
}

// putBack restores what a failed exchange wrote outside the database: the
// settings it replaced, or none, and the token set it replaced, or none,
// unless it keeps the new pair (keepTokens), which it then writes if the
// exchange did not. A lost connection's token set goes back with its record,
// which the rollback kept; it is not Tokens.Forget, which would delete that
// record. It runs in the exchange's transaction, before it ends, and on a
// context of its own, bounded apart from the exchange's. Best effort: a
// failure is logged, and the exchange answers its own error.
func (c *Connector) putBack(ctx context.Context, org uuid.UUID, name string, w exchangeWrites) {
	if !w.tokensWritten && !w.keepTokens {
		return // nothing written: the settings are written after the tokens
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), putBackTimeout)
	defer cancel()
	if w.settingsWritten {
		var err error
		if len(w.settings) == 0 {
			err = c.settings.Delete(ctx, org, name)
		} else {
			err = c.settings.Replace(ctx, org, name, w.settings)
		}
		if err != nil {
			slog.ErrorContext(ctx, "stripe app: a failed exchange could not put the connector's settings back",
				"organization_id", org, "error", err)
		}
	}
	if w.keepTokens {
		if w.tokensSaved {
			return
		}
		if err := c.vault.Write(ctx, org, w.issued); err != nil {
			slog.ErrorContext(ctx, "stripe app: a failed re-authorization could not save the pair Stripe issued; the connection will be lost at its next refresh",
				"organization_id", org, "error", err)
		}
		return
	}
	var err error
	if w.hadTokens {
		err = c.vault.Write(ctx, org, w.tokens)
	} else {
		err = c.vault.Delete(ctx, org)
	}
	if err != nil {
		slog.ErrorContext(ctx, "stripe app: a failed exchange could not put the token set back",
			"organization_id", org, "error", err)
	}
}

// spendState spends the state in a transaction of its own, for an exchange
// whose transaction rolled back once Stripe had accepted the code.
func (c *Connector) spendState(ctx context.Context, key []byte) {
	err := c.connections.Transact(ctx, func(ctx context.Context) error {
		return c.connections.SpendState(ctx, key, c.now())
	})
	if err != nil {
		slog.ErrorContext(ctx, "stripe app: the state of a spent code could not be spent", "error", err)
	}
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
func oauthSettings(current map[string]any, issued grant) map[string]any {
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
	return settings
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

// providerUnavailable is Stripe unreachable before it accepted the code: the
// state stays usable, and the same code can be sent again.
func providerUnavailable() error {
	return kaitenerrors.Unavailable(opExchange+".ProviderUnavailable",
		"Stripe could not be reached to complete the connection; retry in a moment").WithRetryAfter(30 * time.Second)
}

func storageUnavailable() error {
	return kaitenerrors.Unavailable(opExchange+".StorageUnavailable",
		"the connection could not be saved: start it again in a moment")
}

// credentialsUnverified is Stripe unreachable once it accepted the code: the
// code is spent, so asking again cannot work, and no Retry-After says it
// might. Connecting again issues a new code.
func credentialsUnverified() error {
	return kaitenerrors.Unavailable(opExchange+".CredentialsUnverified",
		"Stripe accepted the authorization and could not be reached to check the access it granted: connect Stripe again in a moment")
}

// credentialRefused answers Core's refusal of the credential Stripe issued,
// under the exchange's codes: the provider refused it, could not be reached
// to check it (the code is spent by then: CredentialsUnverified, not the
// ProviderUnavailable of a code still to exchange), or it reaches another
// account than the customers'.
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
		return credentialsUnverified()
	}
}
