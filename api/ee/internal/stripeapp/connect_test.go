package stripeapp

import (
	"bytes"
	"context"
	"encoding/hex"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	billingstripe "github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/stripe"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/connectorhooks"
	connectorschema "github.com/kaitencloud/kaiten/api/internal/modules/connectors/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// fakeCore is Core's connectors facade, as the connection uses it.
type fakeCore struct {
	checkErr, verifyErr, activateErr, stateErr error
	verified                                   []*billingstripe.Settings
	activated                                  []map[string]any
	// onActivate runs as the activation is asked, before it answers;
	// onVerify, as the credential check is.
	onActivate, onVerify func()
}

func (f *fakeCore) CheckActivation(context.Context, caller.OrganizationCaller, string) error {
	return f.checkErr
}

func (f *fakeCore) VerifyCredential(_ context.Context, _ caller.OrganizationCaller, _ string, settings any) error {
	if f.onVerify != nil {
		f.onVerify()
	}
	f.verified = append(f.verified, settings.(*billingstripe.Settings))
	return f.verifyErr
}

func (f *fakeCore) ActivateWithSettings(_ context.Context, _ caller.OrganizationCaller, _ string, settings map[string]any) error {
	if f.onActivate != nil {
		f.onActivate()
	}
	if f.activateErr != nil {
		return f.activateErr
	}
	f.activated = append(f.activated, settings)
	return nil
}

func (f *fakeCore) GetState(_ context.Context, _ caller.OrganizationCaller, name string) (*connectorschema.ConnectorState, error) {
	return &connectorschema.ConnectorState{ConnectorName: name, Available: true, Activated: true}, f.stateErr
}

// memConnections is the connection's database in memory. A transaction is
// serialized and rolled back when its function fails, as PostgreSQL would.
type memConnections struct {
	mu        sync.Mutex
	states    map[string]authState
	records   map[uuid.UUID]oauthRecord
	others    map[string]bool // accounts another organization holds
	activated bool
	connected int // connected events announced by the connection itself
	// failUpsert fails the record's write: the database failing once Stripe
	// accepted the code.
	failUpsert bool
	// failRecord fails the record's read, failOthers the check of the
	// account against the other organizations'.
	failRecord, failOthers bool
	// commitErr fails the commit of a transaction whose function succeeded.
	// The commit reached the database, its answer lost, unless
	// commitRolledBack says it never did.
	commitErr        error
	commitRolledBack bool

	// refreshLocks is the token store's ledger whose organization locks
	// LockRefresh takes, until the transaction ends.
	refreshLocks *memLedger
	held         []*sync.Mutex
	lockCalls    int
	lockErr      error
	// lockRequested, when set, hears each LockRefresh before it waits.
	lockRequested chan struct{}
}

func newConnections() *memConnections {
	return &memConnections{
		states: map[string]authState{}, records: map[uuid.UUID]oauthRecord{}, others: map[string]bool{},
		refreshLocks: newLedger(),
	}
}

func (m *memConnections) Transact(ctx context.Context, fn func(context.Context) error) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	defer func() {
		for _, lock := range m.held {
			lock.Unlock()
		}
		m.held = nil
	}()
	states, records, connected := maps.Clone(m.states), maps.Clone(m.records), m.connected
	if err := fn(ctx); err != nil {
		m.states, m.records, m.connected = states, records, connected
		return err
	}
	if m.commitErr != nil && m.commitRolledBack {
		m.states, m.records, m.connected = states, records, connected
	}
	return m.commitErr
}

// refreshLockHeld reports whether the organization's refresh lock is held.
func (m *memConnections) refreshLockHeld(org uuid.UUID) bool {
	lock, _ := m.refreshLocks.locks.LoadOrStore(org, &sync.Mutex{})
	if lock.(*sync.Mutex).TryLock() {
		lock.(*sync.Mutex).Unlock()
		return false
	}
	return true
}

func (m *memConnections) CreateState(_ context.Context, s authState, now time.Time) error {
	for k, st := range m.states {
		if st.OrganizationID == s.OrganizationID && !now.Before(st.ExpiresAt) {
			delete(m.states, k)
		}
	}
	m.states[hex.EncodeToString(s.Digest)] = s
	return nil
}

func (m *memConnections) LockState(_ context.Context, digest []byte) (authState, bool, error) {
	s, ok := m.states[hex.EncodeToString(digest)]
	return s, ok, nil
}

func (m *memConnections) SpendState(_ context.Context, digest []byte, now time.Time) error {
	s := m.states[hex.EncodeToString(digest)]
	if s.UsedAt == nil {
		s.UsedAt = &now
	}
	m.states[hex.EncodeToString(digest)] = s
	return nil
}

func (m *memConnections) LockRefresh(_ context.Context, org uuid.UUID, _ string) error {
	m.lockCalls++
	if m.lockRequested != nil {
		select {
		case m.lockRequested <- struct{}{}:
		default:
		}
	}
	if m.lockErr != nil {
		return m.lockErr
	}
	lock, _ := m.refreshLocks.locks.LoadOrStore(org, &sync.Mutex{})
	lock.(*sync.Mutex).Lock()
	m.held = append(m.held, lock.(*sync.Mutex))
	return nil
}

func (m *memConnections) Record(_ context.Context, org uuid.UUID, _ string) (oauthRecord, bool, error) {
	if m.failRecord {
		return oauthRecord{}, false, errors.New("database down")
	}
	r, ok := m.records[org]
	return r, ok, nil
}

func (m *memConnections) OtherOrganizationOnAccount(_ context.Context, _ uuid.UUID, _, account string, _ bool) (bool, error) {
	if m.failOthers {
		return false, errors.New("database down")
	}
	return m.others[account], nil
}

func (m *memConnections) UpsertRecord(_ context.Context, org uuid.UUID, _, account string, livemode bool, _ uuid.UUID, _ time.Time) error {
	if m.failUpsert {
		return errors.New("database down")
	}
	m.records[org] = oauthRecord{AccountID: account, Livemode: livemode}
	return nil
}

func (m *memConnections) Activated(context.Context, uuid.UUID, string) (bool, error) {
	return m.activated, nil
}

func (m *memConnections) AnnounceConnected(context.Context, uuid.UUID, string, bool) error {
	m.connected++
	return nil
}

// memSettings is the settings store, failing its reads and writes on
// demand, and refusing a cancelled context as a call to Vault would.
type memSettings struct {
	stored    map[string]any // nil when none is stored
	failRead  bool
	failWrite bool
	deleted   int
	// onChange runs as each write or deletion is asked.
	onChange func()
}

func (s *memSettings) Get(ctx context.Context, _ uuid.UUID, _ string) (map[string]any, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if s.failRead {
		return nil, errors.New("vault down")
	}
	if s.stored == nil {
		return map[string]any{}, nil
	}
	return maps.Clone(s.stored), nil
}

func (s *memSettings) Replace(ctx context.Context, _ uuid.UUID, _ string, settings map[string]any) error {
	if s.onChange != nil {
		s.onChange()
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if s.failWrite {
		return errors.New("vault down")
	}
	s.stored = maps.Clone(settings)
	return nil
}

func (s *memSettings) Delete(ctx context.Context, _ uuid.UUID, _ string) error {
	if s.onChange != nil {
		s.onChange()
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if s.failWrite {
		return errors.New("vault down")
	}
	s.stored = nil
	s.deleted++
	return nil
}

// codeServer is Stripe's token exchange: each code works once, for its
// account and mode.
type codeServer struct {
	mu        sync.Mutex
	codes     map[string]grant
	exchanges int
	status    int
}

func (s *codeServer) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.status != 0 {
		w.WriteHeader(s.status)
		return
	}
	if r.PostFormValue("grant_type") != "authorization_code" {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	s.exchanges++
	g, ok := s.codes[r.PostFormValue("code")]
	if !ok {
		w.Header().Set("Request-Id", "req_used")
		w.WriteHeader(http.StatusBadRequest)
		_, _ = w.Write([]byte(`{"error":"invalid_grant"}`))
		return
	}
	delete(s.codes, r.PostFormValue("code"))
	_, _ = fmt.Fprintf(w, `{"access_token":%q,"refresh_token":%q,"livemode":%t,"stripe_user_id":%q}`, g.AccessToken, g.RefreshToken, g.Livemode, g.StripeUserID)
}

type connectFixture struct {
	connector   *Connector
	core        *fakeCore
	connections *memConnections
	settings    *memSettings
	vault       *memVault
	stripe      *codeServer
	cl          caller.OrganizationCaller
	now         time.Time
}

func newConnectFixture(t *testing.T) *connectFixture {
	t.Helper()
	dir := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(dir, "test"), []byte("rk_test_App"), 0o600))
	stripeServer := &codeServer{codes: map[string]grant{
		"ac_1": {AccessToken: "ek_test_1", RefreshToken: "rt_1", StripeUserID: "acct_1", Livemode: false},
	}}
	server := httptest.NewServer(stripeServer)
	t.Cleanup(server.Close)
	f := &connectFixture{
		core: &fakeCore{}, connections: newConnections(), vault: &memVault{sets: map[uuid.UUID]tokenSet{}},
		settings: &memSettings{stored: map[string]any{"connectionKind": "KEY", "stripeSecretKey": "rk_test_Old", "autoFinalize": false}},
		stripe:   stripeServer,
		cl:       caller.Static(uuid.New(), uuid.New(), []string{"write:organizations", "read:organizations"}),
		now:      time.Date(2027, 1, 4, 10, 0, 0, 0, time.UTC),
	}
	f.connector = &Connector{
		cfg: Config{
			Test:        Mode{InstallURL: "https://marketplace.stripe.com/oauth/v2/test/authorize?client_id=ca_1", KeyFile: filepath.Join(dir, "test")},
			RedirectURI: "https://app.kaiten.sh/integrations/connectors/stripe/callback",
		},
		core: func() core { return f.core }, connections: f.connections, settings: f.settings, vault: f.vault,
		api: oauthAPI{base: server.URL, client: server.Client()}, now: func() time.Time { return f.now },
		random: bytes.NewReader(bytes.Repeat([]byte{7}, 4096)),
	}
	return f
}

func (f *connectFixture) authorize(t *testing.T) string {
	t.Helper()
	out, err := f.connector.Authorize(t.Context(), f.cl, stripeConnector, false)
	require.NoError(t, err)
	link, err := url.Parse(out.AuthorizeURL)
	require.NoError(t, err)
	return link.Query().Get("state")
}

func apiCode(t *testing.T, err error) (string, int) {
	t.Helper()
	var apiErr *kaitenerrors.Error
	require.ErrorAs(t, err, &apiErr)
	return apiErr.Code, apiErr.HTTPStatus()
}

func TestAuthorize(t *testing.T) {
	f := newConnectFixture(t)

	out, err := f.connector.Authorize(t.Context(), f.cl, stripeConnector, false)

	require.NoError(t, err)
	require.Equal(t, f.now.Add(stateLifetime), out.ExpiresAt)
	link, err := url.Parse(out.AuthorizeURL)
	require.NoError(t, err)
	require.Equal(t, "marketplace.stripe.com", link.Host)
	require.Equal(t, "ca_1", link.Query().Get("client_id"), "the install link is kept")
	require.Equal(t, f.connector.cfg.RedirectURI, link.Query().Get("redirect_uri"))
	state := link.Query().Get("state")
	require.Len(t, state, 43, "32 random bytes")

	require.Len(t, f.connections.states, 1)
	for k, stored := range f.connections.states {
		require.NotContains(t, k, state, "only the digest is kept")
		require.Equal(t, digest(state), stored.Digest)
		require.Equal(t, f.cl.OrganizationID(), stored.OrganizationID)
		require.Equal(t, f.cl.UserID(), stored.UserID)
		require.False(t, stored.Livemode)
	}
}

func TestAuthorizeRefusals(t *testing.T) {
	t.Run("a connector without OAuth", func(t *testing.T) {
		f := newConnectFixture(t)
		_, err := f.connector.Authorize(t.Context(), f.cl, "kaiten.integration.crm.attio", false)
		c, status := apiCode(t, err)
		require.Equal(t, "CreateConnectorAuthorization.OAuthNotOffered", c)
		require.Equal(t, http.StatusUnprocessableEntity, status)
	})

	t.Run("a mode the app is not configured for", func(t *testing.T) {
		f := newConnectFixture(t)
		_, err := f.connector.Authorize(t.Context(), f.cl, stripeConnector, true)
		c, _ := apiCode(t, err)
		require.Equal(t, "CreateConnectorAuthorization.OAuthNotOffered", c)
	})

	t.Run("a key file of the other mode: nobody is sent to install the app", func(t *testing.T) {
		f := newConnectFixture(t)
		require.NoError(t, os.WriteFile(f.connector.cfg.Test.KeyFile, []byte("rk_live_App"), 0o600))
		_, err := f.connector.Authorize(t.Context(), f.cl, stripeConnector, false)
		c, _ := apiCode(t, err)
		require.Equal(t, "CreateConnectorAuthorization.OAuthNotOffered", c)
		require.Empty(t, f.connections.states)
	})

	t.Run("an invalid name", func(t *testing.T) {
		f := newConnectFixture(t)
		_, err := f.connector.Authorize(t.Context(), f.cl, "Stripe!", false)
		c, status := apiCode(t, err)
		require.Equal(t, "CreateConnectorAuthorization.InvalidConnectorName", c)
		require.Equal(t, http.StatusBadRequest, status)
	})

	t.Run("the activation's refusals, under the operation's name", func(t *testing.T) {
		f := newConnectFixture(t)
		f.core.checkErr = kaitenerrors.Forbidden("ActivateConnector.NotEntitled", "not licensed")
		_, err := f.connector.Authorize(t.Context(), f.cl, stripeConnector, false)
		c, status := apiCode(t, err)
		require.Equal(t, "CreateConnectorAuthorization.NotEntitled", c)
		require.Equal(t, http.StatusForbidden, status)
		require.Empty(t, f.connections.states, "nobody is sent to Stripe for nothing")
	})

	t.Run("an organization at its active-connector limit", func(t *testing.T) {
		f := newConnectFixture(t)
		f.core.checkErr = kaitenerrors.Conflict("ActivateConnector.EntitlementLimitReached", "Active connector limit reached for this organization")
		_, err := f.connector.Authorize(t.Context(), f.cl, stripeConnector, false)
		c, status := apiCode(t, err)
		require.Equal(t, "CreateConnectorAuthorization.EntitlementLimitReached", c)
		require.Equal(t, http.StatusConflict, status)
		require.Empty(t, f.connections.states, "not sent to Stripe to be refused on the way back")
	})
}

func TestExchangeConnects(t *testing.T) {
	f := newConnectFixture(t)
	state := f.authorize(t)

	got, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)

	require.NoError(t, err)
	require.True(t, got.Activated)
	require.Equal(t, tokenSet{AccessToken: "ek_test_1", RefreshToken: "rt_1", AccessTokenExpiresAt: f.now.Add(accessTokenLifetime)}, f.vault.sets[f.cl.OrganizationID()])
	require.Equal(t, map[string]any{"connectionKind": "OAUTH", "livemode": false, "stripeAccountId": "acct_1", "autoFinalize": false},
		f.settings.stored, "the key leaves, the options stay")
	require.Equal(t, oauthRecord{AccountID: "acct_1"}, f.connections.records[f.cl.OrganizationID()])
	require.Len(t, f.core.verified, 1)
	require.Equal(t, "ek_test_1", f.core.verified[0].AccessToken, "the credential is checked with the new token, before anything is stored")
	require.Equal(t, []map[string]any{f.settings.stored}, f.core.activated)
	require.Zero(t, f.connections.connected, "activating announces it")
	require.Equal(t, 1, f.connections.lockCalls, "the grant is stored under the refresh lock")

	_, err = f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)
	c, _ := apiCode(t, err)
	require.Equal(t, "ExchangeConnectorAuthorization.StateInvalid", c, "a state is used once")
}

func TestExchangeRefusesAStateThatIsNotTheCallers(t *testing.T) {
	for name, tc := range map[string]struct {
		mutate func(f *connectFixture)
		spent  bool
	}{
		"unknown":              {mutate: func(*connectFixture) {}},
		"expired":              {mutate: func(f *connectFixture) { f.now = f.now.Add(stateLifetime) }},
		"another user":         {mutate: func(f *connectFixture) { f.cl = caller.Static(uuid.New(), f.cl.OrganizationID(), f.cl.Scopes()) }},
		"another organization": {mutate: func(f *connectFixture) { f.cl = caller.Static(f.cl.UserID(), uuid.New(), f.cl.Scopes()) }},
	} {
		t.Run(name, func(t *testing.T) {
			f := newConnectFixture(t)
			state := f.authorize(t)
			if name == "unknown" {
				state = "not-a-state"
			}
			tc.mutate(f)

			_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)

			c, status := apiCode(t, err)
			require.Equal(t, "ExchangeConnectorAuthorization.StateInvalid", c)
			require.Equal(t, http.StatusUnprocessableEntity, status)
			require.Zero(t, f.stripe.exchanges, "Stripe is not called")
			for _, s := range f.connections.states {
				require.Nil(t, s.UsedAt, "a state presented by someone else is not spent")
			}
		})
	}
}

// Before Stripe accepted the code, a failure leaves the state usable; after,
// every refusal spends it.
func TestExchangeFailures(t *testing.T) {
	t.Run("stripe unreachable: the state stays usable", func(t *testing.T) {
		f := newConnectFixture(t)
		state := f.authorize(t)
		f.stripe.status = http.StatusServiceUnavailable
		_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)
		c, status := apiCode(t, err)
		require.Equal(t, "ExchangeConnectorAuthorization.ProviderUnavailable", c)
		require.Equal(t, http.StatusServiceUnavailable, status)

		f.stripe.status = 0
		_, err = f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)
		require.NoError(t, err)
	})

	t.Run("a key file of the other mode: unavailable before Stripe, the state stays usable", func(t *testing.T) {
		f := newConnectFixture(t)
		state := f.authorize(t)
		require.NoError(t, os.WriteFile(f.connector.cfg.Test.KeyFile, []byte("rk_live_App"), 0o600))
		_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)
		c, _ := apiCode(t, err)
		require.Equal(t, "ExchangeConnectorAuthorization.ProviderUnavailable", c)
		require.Zero(t, f.stripe.exchanges, "the code is not sent with the wrong key")
		for _, s := range f.connections.states {
			require.Nil(t, s.UsedAt)
		}

		require.NoError(t, os.WriteFile(f.connector.cfg.Test.KeyFile, []byte("rk_test_App"), 0o600))
		_, err = f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)
		require.NoError(t, err, "the same code works once the key is put right")
	})

	t.Run("the app's key refused: unavailable, the state stays usable", func(t *testing.T) {
		f := newConnectFixture(t)
		state := f.authorize(t)
		f.stripe.status = http.StatusUnauthorized
		_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)
		c, _ := apiCode(t, err)
		require.Equal(t, "ExchangeConnectorAuthorization.ProviderUnavailable", c)
		for _, s := range f.connections.states {
			require.Nil(t, s.UsedAt)
		}
	})

	for name, tc := range map[string]struct {
		code   string
		mutate func(f *connectFixture)
		want   string
		status int
	}{
		"a refused code": {code: "ac_used", mutate: func(*connectFixture) {}, want: "ExchangeConnectorAuthorization.CodeRejected", status: 422},
		"another account than before": {code: "ac_1", mutate: func(f *connectFixture) {
			f.connections.records[f.cl.OrganizationID()] = oauthRecord{AccountID: "acct_9"}
		}, want: "ExchangeConnectorAuthorization.AccountChanged", status: 409},
		"the credential check finds another account": {code: "ac_1", mutate: func(f *connectFixture) {
			f.core.verifyErr = &connectorhooks.CredentialRefusal{Reason: connectorhooks.CredentialAccountChanged}
		}, want: "ExchangeConnectorAuthorization.AccountChanged", status: 409},
		"the credential check: Stripe refuses the credential": {code: "ac_1", mutate: func(f *connectFixture) {
			f.core.verifyErr = &connectorhooks.CredentialRefusal{Reason: connectorhooks.CredentialRejected, ProviderCode: "account_invalid"}
		}, want: "ExchangeConnectorAuthorization.CredentialsRejected", status: 422},
		"the credential check: Stripe unreachable": {code: "ac_1", mutate: func(f *connectFixture) {
			f.core.verifyErr = &connectorhooks.CredentialRefusal{Reason: connectorhooks.CredentialProviderUnavailable}
		}, want: "ExchangeConnectorAuthorization.CredentialsUnverified", status: 503},
		"the credential check: a scope missing": {code: "ac_1", mutate: func(f *connectFixture) {
			f.core.verifyErr = kaitenerrors.Forbidden("Auth.InsufficientScope", "x")
		}, want: "Auth.InsufficientScope", status: 403},
		"an account in use":          {code: "ac_1", mutate: func(f *connectFixture) { f.connections.others["acct_1"] = true }, want: "ExchangeConnectorAuthorization.AccountInUse", status: 409},
		"vault refuses the settings": {code: "ac_1", mutate: func(f *connectFixture) { f.settings.failWrite = true }, want: "ExchangeConnectorAuthorization.StorageUnavailable", status: 503},
		"vault refuses the tokens":   {code: "ac_1", mutate: func(f *connectFixture) { f.vault.failWrite = true }, want: "ExchangeConnectorAuthorization.StorageUnavailable", status: 503},
		"another mode than asked": {code: "ac_live", mutate: func(f *connectFixture) {
			f.stripe.codes["ac_live"] = grant{AccessToken: "ek_live_1", RefreshToken: "rt_1", StripeUserID: "acct_1", Livemode: true}
		}, want: "ExchangeConnectorAuthorization.CodeRejected", status: 422},
	} {
		t.Run(name+": the state is spent", func(t *testing.T) {
			f := newConnectFixture(t)
			state := f.authorize(t)
			tc.mutate(f)
			before := maps.Clone(f.settings.stored)

			_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, tc.code, state)

			c, status := apiCode(t, err)
			require.Equal(t, tc.want, c)
			require.Equal(t, tc.status, status)
			for _, s := range f.connections.states {
				require.NotNil(t, s.UsedAt, "spent with the code")
			}
			require.Equal(t, before, f.settings.stored, "the settings are as they were")
			require.False(t, f.vault.stored(f.cl.OrganizationID()), "no token set is left behind")
			require.Empty(t, f.core.activated)
		})
	}

	// What the connection replaces is read before the code is sent: unread,
	// nothing is sent or written, and the same code and state connect once
	// Vault answers.
	for name, fail := range map[string]func(f *connectFixture, failing bool){
		"the settings cannot be read":  func(f *connectFixture, failing bool) { f.settings.failRead = failing },
		"the token set cannot be read": func(f *connectFixture, failing bool) { f.vault.failRead = failing },
		"the record cannot be read":    func(f *connectFixture, failing bool) { f.connections.failRecord = failing },
	} {
		t.Run(name+": unavailable before Stripe, the state stays usable", func(t *testing.T) {
			f := newConnectFixture(t)
			state := f.authorize(t)
			before := maps.Clone(f.settings.stored)
			fail(f, true)

			_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)

			c, status := apiCode(t, err)
			require.Equal(t, "ExchangeConnectorAuthorization.StorageUnavailable", c)
			require.Equal(t, http.StatusServiceUnavailable, status)
			require.Zero(t, f.stripe.exchanges, "the code is not sent")
			require.Nil(t, f.connections.states[hex.EncodeToString(digest(state))].UsedAt, "the state is not spent")
			require.Zero(t, f.vault.writes, "nothing is written before what it replaces is read")
			require.Equal(t, before, f.settings.stored)
			require.Empty(t, f.connections.records)
			require.Empty(t, f.core.activated)

			fail(f, false)
			_, err = f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)
			require.NoError(t, err, "the same code and state connect")
		})
	}

	t.Run("a credential Core refuses is answered under the exchange's codes, with what Stripe said", func(t *testing.T) {
		f := newConnectFixture(t)
		state := f.authorize(t)
		f.core.verifyErr = &connectorhooks.CredentialRefusal{
			Reason: connectorhooks.CredentialRejected, ProviderCode: "account_invalid",
			ProviderRequestID: "req_1", ProviderMessage: "the account is closed",
		}
		_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)
		var apiErr *kaitenerrors.Error
		require.ErrorAs(t, err, &apiErr)
		require.Equal(t, "the payment provider refused the credentials: the account is closed", apiErr.Message)
		require.Len(t, apiErr.Errors, 1)
		require.Equal(t, "body.code", apiErr.Errors[0].Location)
		require.Equal(t, map[string]string{"providerCode": "account_invalid", "providerRequestId": "req_1"}, apiErr.Errors[0].Value)

		f = newConnectFixture(t)
		state = f.authorize(t)
		f.core.verifyErr = &connectorhooks.CredentialRefusal{Reason: connectorhooks.CredentialProviderUnavailable}
		_, err = f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)
		require.ErrorAs(t, err, &apiErr)
		require.Zero(t, apiErr.RetryAfter, "the code is spent: asking again cannot work, connecting again can")
	})

	t.Run("stripe unreachable before it accepted the code: a retry in 30 s can work", func(t *testing.T) {
		f := newConnectFixture(t)
		state := f.authorize(t)
		f.stripe.status = http.StatusServiceUnavailable
		_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)
		var apiErr *kaitenerrors.Error
		require.ErrorAs(t, err, &apiErr)
		require.Equal(t, "ExchangeConnectorAuthorization.ProviderUnavailable", apiErr.Code)
		require.Equal(t, 30*time.Second, apiErr.RetryAfter)
	})

	t.Run("an activation refused meanwhile rolls the writes back, under the operation's name", func(t *testing.T) {
		f := newConnectFixture(t)
		state := f.authorize(t)
		f.core.activateErr = kaitenerrors.Forbidden("ActivateConnector.NotEntitled", "the licence went")
		_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)
		c, _ := apiCode(t, err)
		require.Equal(t, "ExchangeConnectorAuthorization.NotEntitled", c)
		require.Empty(t, f.connections.records)
	})
}

// An exchange refused once it wrote the tokens and the settings (its
// activation refused meanwhile, the database failing) puts back what was
// there: Vault is not in the transaction that rolls the rest back.
func TestExchangeRefusedAtActivationPutsBackWhatItWrote(t *testing.T) {
	atTheLimit := kaitenerrors.Conflict("ActivateConnector.EntitlementLimitReached", "Active connector limit reached for this organization")
	spent := func(t *testing.T, f *connectFixture) {
		t.Helper()
		require.NotEmpty(t, f.connections.states)
		for _, s := range f.connections.states {
			require.NotNil(t, s.UsedAt, "the code is spent at Stripe: so is the state")
		}
	}

	t.Run("a key's settings come back, and the new tokens go", func(t *testing.T) {
		f := newConnectFixture(t)
		state := f.authorize(t)
		before := maps.Clone(f.settings.stored)
		f.core.activateErr = atTheLimit

		_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)

		c, status := apiCode(t, err)
		require.Equal(t, "ExchangeConnectorAuthorization.EntitlementLimitReached", c)
		require.Equal(t, http.StatusConflict, status)
		require.Equal(t, before, f.settings.stored, "the key connects Stripe as before")
		require.False(t, f.vault.stored(f.cl.OrganizationID()), "the new tokens are forgotten")
		require.Empty(t, f.connections.records, "no record")
		spent(t, f)
	})

	t.Run("no settings before, none after", func(t *testing.T) {
		f := newConnectFixture(t)
		f.settings.stored = nil
		state := f.authorize(t)
		f.core.activateErr = atTheLimit

		_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)

		c, _ := apiCode(t, err)
		require.Equal(t, "ExchangeConnectorAuthorization.EntitlementLimitReached", c)
		require.Nil(t, f.settings.stored)
		require.Equal(t, 1, f.settings.deleted, "deleted, not written empty")
		require.False(t, f.vault.stored(f.cl.OrganizationID()))
	})

	t.Run("a lost connection keeps its settings, its token set and its record", func(t *testing.T) {
		f := newConnectFixture(t)
		org := f.cl.OrganizationID()
		lostSettings := map[string]any{"connectionKind": "OAUTH", "livemode": false, "stripeAccountId": "acct_1", "autoFinalize": false}
		lostTokens := tokenSet{AccessToken: "ek_test_old", RefreshToken: "rt_old", AccessTokenExpiresAt: f.now.Add(-time.Hour)}
		f.settings.stored = maps.Clone(lostSettings)
		f.vault.sets[org] = lostTokens
		f.connections.activated = true
		f.connections.records[org] = oauthRecord{AccountID: "acct_1", Lost: true}
		state := f.authorize(t)
		f.core.activateErr = kaitenerrors.Forbidden("ActivateConnector.NotEntitled", "the licence went")

		_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)

		c, _ := apiCode(t, err)
		require.Equal(t, "ExchangeConnectorAuthorization.NotEntitled", c)
		require.Equal(t, lostSettings, f.settings.stored)
		require.Equal(t, lostTokens, f.vault.sets[org], "the set the record still points to")
		require.Equal(t, oauthRecord{AccountID: "acct_1", Lost: true}, f.connections.records[org], "still lost")
		require.Zero(t, f.connections.connected)
	})

	// Unread, the set would be taken for none, and a failure after the
	// writes would delete the one the lost record still points to.
	t.Run("a lost connection whose token set cannot be read is left as it was", func(t *testing.T) {
		f := newConnectFixture(t)
		org := f.cl.OrganizationID()
		lostSettings := map[string]any{"connectionKind": "OAUTH", "livemode": false, "stripeAccountId": "acct_1"}
		lostTokens := tokenSet{AccessToken: "ek_test_old", RefreshToken: "rt_old", AccessTokenExpiresAt: f.now.Add(-time.Hour)}
		f.settings.stored = maps.Clone(lostSettings)
		f.vault.sets[org] = lostTokens
		f.connections.activated = true
		f.connections.records[org] = oauthRecord{AccountID: "acct_1", Lost: true}
		state := f.authorize(t)
		f.vault.failRead = true
		f.core.activateErr = kaitenerrors.Forbidden("ActivateConnector.NotEntitled", "the licence went")

		_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)

		c, status := apiCode(t, err)
		require.Equal(t, "ExchangeConnectorAuthorization.StorageUnavailable", c)
		require.Equal(t, http.StatusServiceUnavailable, status)
		require.Zero(t, f.stripe.exchanges, "the code is not sent")
		require.Zero(t, f.vault.writes, "nothing written over a set it could not read")
		require.Equal(t, lostTokens, f.vault.sets[org], "the set the record still points to")
		require.Equal(t, lostSettings, f.settings.stored)
		require.Equal(t, oauthRecord{AccountID: "acct_1", Lost: true}, f.connections.records[org])
		require.Nil(t, f.connections.states[hex.EncodeToString(digest(state))].UsedAt, "the state is not spent")
	})

	t.Run("even once the request is cancelled", func(t *testing.T) {
		f := newConnectFixture(t)
		state := f.authorize(t)
		before := maps.Clone(f.settings.stored)
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		f.core.activateErr = atTheLimit
		f.core.onActivate = cancel

		_, err := f.connector.Exchange(ctx, f.cl, stripeConnector, "ac_1", state)

		c, _ := apiCode(t, err)
		require.Equal(t, "ExchangeConnectorAuthorization.EntitlementLimitReached", c)
		require.Equal(t, before, f.settings.stored)
		require.False(t, f.vault.stored(f.cl.OrganizationID()))
		spent(t, f)
	})

	t.Run("a put-back that fails still answers the activation's refusal", func(t *testing.T) {
		f := newConnectFixture(t)
		state := f.authorize(t)
		f.core.activateErr = atTheLimit
		f.core.onActivate = func() {
			f.settings.failWrite = true
			f.vault.failWrite, f.vault.failDelete = true, true
		}

		_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)

		c, status := apiCode(t, err)
		require.Equal(t, "ExchangeConnectorAuthorization.EntitlementLimitReached", c)
		require.Equal(t, http.StatusConflict, status)
		spent(t, f)
	})

	t.Run("the database failing once Stripe accepted the code spends the state in a transaction of its own", func(t *testing.T) {
		f := newConnectFixture(t)
		state := f.authorize(t)
		before := maps.Clone(f.settings.stored)
		f.connections.failUpsert = true

		_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)

		require.EqualError(t, err, "database down")
		spent(t, f)
		require.Equal(t, before, f.settings.stored)
		require.False(t, f.vault.stored(f.cl.OrganizationID()))
		require.Empty(t, f.core.activated)

		f.connections.failUpsert = false
		_, err = f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)
		c, _ := apiCode(t, err)
		require.Equal(t, "ExchangeConnectorAuthorization.StateInvalid", c, "the state is not exchanged twice")
	})
}

// refreshInFlight starts a refresh of the organization's previous grant (an
// expired rt_0, of the mode livemode says) and holds it once Stripe rotated
// the pair to rt_1, before it saves it, under the refresh lock. exchange runs
// then, and the refresh is let go once the exchange asked for the lock (or
// finished without it).
func refreshInFlight(t *testing.T, f *connectFixture, livemode bool, exchange func() error) (refreshErr, exchangeErr error) {
	t.Helper()
	org := f.cl.OrganizationID()
	f.vault.sets[org] = tokenSet{AccessToken: "ek_test_0", RefreshToken: "rt_0", AccessTokenExpiresAt: f.now} // expired
	ledger := newLedger()
	ledger.records[org] = record{Livemode: livemode}
	f.connections.refreshLocks = ledger
	f.connections.lockRequested = make(chan struct{}, 1)
	inFlight, release := make(chan struct{}), make(chan struct{})
	refreshServer := &tokenServer{valid: "rt_0", onRefresh: func() { close(inFlight); <-release }}
	server := httptest.NewServer(refreshServer)
	t.Cleanup(server.Close)
	tokens := &Tokens{
		cfg: f.connector.cfg, ledger: ledger, vault: f.vault, api: oauthAPI{base: server.URL, client: server.Client()},
		now: func() time.Time { return f.now }, sleep: func(time.Duration) {}, timeout: 5 * time.Second,
	}

	refreshed := make(chan error, 1)
	go func() {
		_, err := tokens.AccessToken(t.Context(), org)
		refreshed <- err
	}()
	<-inFlight
	exchanged := make(chan error, 1)
	go func() { exchanged <- exchange() }()
	select {
	case <-f.connections.lockRequested:
	case err := <-exchanged:
		exchanged <- err // done without waiting: the assertions say what it cost
	}
	close(release)
	return <-refreshed, <-exchanged
}

// A refresh of the previous grant in flight when a new exchange stores its
// own: the exchange waits for the refresh lock, so the pair it writes is the
// one kept, not the refreshed one the refresh would write after it.
func TestAnExchangeWaitsForARefreshInFlight(t *testing.T) {
	f := newConnectFixture(t)
	org := f.cl.OrganizationID()
	f.connections.records[org] = oauthRecord{AccountID: "acct_1"}
	f.stripe.codes["ac_new"] = grant{AccessToken: "ek_test_App", RefreshToken: "rt_App", StripeUserID: "acct_1", Livemode: false}
	state := f.authorize(t)

	refreshErr, exchangeErr := refreshInFlight(t, f, false, func() error {
		_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_new", state)
		return err
	})

	require.NoError(t, refreshErr)
	require.NoError(t, exchangeErr)
	require.Equal(t, tokenSet{AccessToken: "ek_test_App", RefreshToken: "rt_App", AccessTokenExpiresAt: f.now.Add(accessTokenLifetime)},
		f.vault.sets[org], "the new grant's pair is kept")
}

// The same refresh in flight, and an exchange refused at its activation that
// re-authorizes the connection ACTIVE on this account and mode: Stripe
// retired the pair the refresh saved when it issued the exchange's, so the
// exchange's pair is the one kept.
func TestARefusedReauthorizationKeepsTheNewPairOverARefreshedOne(t *testing.T) {
	f := newConnectFixture(t)
	org := f.cl.OrganizationID()
	f.connections.records[org] = oauthRecord{AccountID: "acct_1"}
	f.stripe.codes["ac_new"] = grant{AccessToken: "ek_test_App", RefreshToken: "rt_App", StripeUserID: "acct_1", Livemode: false}
	f.core.activateErr = kaitenerrors.Conflict("ActivateConnector.EntitlementLimitReached", "Active connector limit reached for this organization")
	state := f.authorize(t)

	refreshErr, exchangeErr := refreshInFlight(t, f, false, func() error {
		_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_new", state)
		return err
	})

	require.NoError(t, refreshErr)
	c, _ := apiCode(t, exchangeErr)
	require.Equal(t, "ExchangeConnectorAuthorization.EntitlementLimitReached", c)
	require.Equal(t, tokenSet{AccessToken: "ek_test_App", RefreshToken: "rt_App", AccessTokenExpiresAt: f.now.Add(accessTokenLifetime)},
		f.vault.sets[org], "the pair Stripe issued last is kept")
}

// A refresh in flight of the live connection, and an exchange of a test-mode
// code on the same account refused at its activation: Stripe's live grant
// still stands, so the token set put back is the one read under the lock,
// the pair the refresh saved, not the one the refresh replaced, whose
// refresh token Stripe no longer takes.
func TestARefusedExchangePutsBackThePairARefreshSaved(t *testing.T) {
	f := newConnectFixture(t)
	org := f.cl.OrganizationID()
	liveKey := filepath.Join(t.TempDir(), "live")
	require.NoError(t, os.WriteFile(liveKey, []byte("rk_live_App"), 0o600))
	f.connector.cfg.Live = Mode{InstallURL: "https://marketplace.stripe.com/oauth/v2/authorize?client_id=ca_1", KeyFile: liveKey}
	f.connections.records[org] = oauthRecord{AccountID: "acct_1", Livemode: true}
	f.stripe.codes["ac_new"] = grant{AccessToken: "ek_test_App", RefreshToken: "rt_App", StripeUserID: "acct_1", Livemode: false}
	f.core.activateErr = kaitenerrors.Conflict("ActivateConnector.EntitlementLimitReached", "Active connector limit reached for this organization")
	state := f.authorize(t)

	refreshErr, exchangeErr := refreshInFlight(t, f, true, func() error {
		_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_new", state)
		return err
	})

	require.NoError(t, refreshErr)
	c, _ := apiCode(t, exchangeErr)
	require.Equal(t, "ExchangeConnectorAuthorization.EntitlementLimitReached", c)
	require.Equal(t, tokenSet{AccessToken: "ek_test_1", RefreshToken: "rt_1", AccessTokenExpiresAt: f.now.Add(accessTokenLifetime)},
		f.vault.sets[org], "the refreshed pair is put back")
	require.Equal(t, oauthRecord{AccountID: "acct_1", Livemode: true}, f.connections.records[org], "the live connection stands")
}

// A re-authorization of the connection ACTIVE on the same account and mode
// that fails once it wrote: Stripe retired the old pair when it issued the
// new one, so the new pair stays, and the connection keeps working on it.
// Another mode, or a lost connection, gets its own token set back.
func TestAFailedReauthorizationOfAnActiveConnection(t *testing.T) {
	oldTokens := func(f *connectFixture) tokenSet {
		return tokenSet{AccessToken: "ek_test_old", RefreshToken: "rt_old", AccessTokenExpiresAt: f.now.Add(30 * time.Minute)}
	}
	newTokens := func(f *connectFixture) tokenSet {
		return tokenSet{AccessToken: "ek_test_1", RefreshToken: "rt_1", AccessTokenExpiresAt: f.now.Add(accessTokenLifetime)}
	}
	for name, tc := range map[string]struct {
		previous oauthRecord
		fail     func(f *connectFixture)
		want     func(f *connectFixture) tokenSet
	}{
		"the database failing: the new pair stays": {
			previous: oauthRecord{AccountID: "acct_1"},
			fail:     func(f *connectFixture) { f.connections.failUpsert = true },
			want:     newTokens,
		},
		"the activation refused: the new pair stays": {
			previous: oauthRecord{AccountID: "acct_1"},
			fail: func(f *connectFixture) {
				f.core.activateErr = kaitenerrors.Forbidden("ActivateConnector.NotEntitled", "the licence went")
			},
			want: newTokens,
		},
		"the settings not saved: the new pair stays": {
			previous: oauthRecord{AccountID: "acct_1"},
			fail:     func(f *connectFixture) { f.settings.failWrite = true },
			want:     newTokens,
		},
		// Refused or failing once Stripe issued the pair, before it was
		// written: it is written then, over the one Stripe retired.
		"stripe unreachable for the credential check: the new pair is saved": {
			previous: oauthRecord{AccountID: "acct_1"},
			fail: func(f *connectFixture) {
				f.core.verifyErr = &connectorhooks.CredentialRefusal{Reason: connectorhooks.CredentialProviderUnavailable}
			},
			want: newTokens,
		},
		"the account check failing: the new pair is saved": {
			previous: oauthRecord{AccountID: "acct_1"},
			fail:     func(f *connectFixture) { f.connections.failOthers = true },
			want:     newTokens,
		},
		"the new pair not saved at first: saved by the put-back": {
			previous: oauthRecord{AccountID: "acct_1"},
			fail: func(f *connectFixture) {
				f.vault.failWrite = true
				f.vault.onChange = func() {
					if f.vault.writes > 1 {
						f.vault.failWrite = false
					}
				}
			},
			want: newTokens,
		},
		"stripe unreachable for the credential check of the other mode: its pair is kept": {
			previous: oauthRecord{AccountID: "acct_1", Livemode: true},
			fail: func(f *connectFixture) {
				f.core.verifyErr = &connectorhooks.CredentialRefusal{Reason: connectorhooks.CredentialProviderUnavailable}
			},
			want: oldTokens,
		},
		"stripe unreachable for the credential check of a lost connection: its pair is kept": {
			previous: oauthRecord{AccountID: "acct_1", Lost: true},
			fail: func(f *connectFixture) {
				f.core.verifyErr = &connectorhooks.CredentialRefusal{Reason: connectorhooks.CredentialProviderUnavailable}
			},
			want: oldTokens,
		},
		"a connection of the other mode gets its pair back": {
			previous: oauthRecord{AccountID: "acct_1", Livemode: true},
			fail:     func(f *connectFixture) { f.connections.failUpsert = true },
			want:     oldTokens,
		},
		"a lost connection gets its pair back, with its record": {
			previous: oauthRecord{AccountID: "acct_1", Lost: true},
			fail:     func(f *connectFixture) { f.connections.failUpsert = true },
			want:     oldTokens,
		},
	} {
		t.Run(name, func(t *testing.T) {
			f := newConnectFixture(t)
			org := f.cl.OrganizationID()
			previousSettings := map[string]any{"connectionKind": "OAUTH", "livemode": tc.previous.Livemode, "stripeAccountId": "acct_1", "autoFinalize": false}
			f.settings.stored = maps.Clone(previousSettings)
			f.vault.sets[org] = oldTokens(f)
			f.connections.activated = true
			f.connections.records[org] = tc.previous
			state := f.authorize(t)
			tc.fail(f)

			_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)

			require.Error(t, err)
			require.Equal(t, tc.want(f), f.vault.sets[org])
			require.Equal(t, previousSettings, f.settings.stored, "the settings it replaced come back")
			require.Equal(t, tc.previous, f.connections.records[org], "the record is as it was")
			for _, s := range f.connections.states {
				require.NotNil(t, s.UsedAt, "the code is spent at Stripe: so is the state")
			}
		})
	}
}

// A live install link that Stripe answers in test mode, for the account and
// mode of the connection ACTIVE: refused, and the pair Stripe issued, which
// retired the connection's, is saved.
func TestAModeMismatchOverTheConnectionsOwnKeepsTheNewPair(t *testing.T) {
	f := newConnectFixture(t)
	org := f.cl.OrganizationID()
	liveKey := filepath.Join(t.TempDir(), "live")
	require.NoError(t, os.WriteFile(liveKey, []byte("rk_live_App"), 0o600))
	f.connector.cfg.Live = Mode{InstallURL: "https://marketplace.stripe.com/oauth/v2/authorize?client_id=ca_1", KeyFile: liveKey}
	settings := map[string]any{"connectionKind": "OAUTH", "livemode": false, "stripeAccountId": "acct_1"}
	f.settings.stored = maps.Clone(settings)
	f.vault.sets[org] = tokenSet{AccessToken: "ek_test_old", RefreshToken: "rt_old", AccessTokenExpiresAt: f.now.Add(30 * time.Minute)}
	f.connections.activated = true
	f.connections.records[org] = oauthRecord{AccountID: "acct_1"}
	out, err := f.connector.Authorize(t.Context(), f.cl, stripeConnector, true)
	require.NoError(t, err)
	link, err := url.Parse(out.AuthorizeURL)
	require.NoError(t, err)

	_, err = f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", link.Query().Get("state"))

	c, _ := apiCode(t, err)
	require.Equal(t, "ExchangeConnectorAuthorization.CodeRejected", c)
	require.Equal(t, tokenSet{AccessToken: "ek_test_1", RefreshToken: "rt_1", AccessTokenExpiresAt: f.now.Add(accessTokenLifetime)},
		f.vault.sets[org], "the pair Stripe issued last")
	require.Equal(t, settings, f.settings.stored)
	require.Equal(t, oauthRecord{AccountID: "acct_1"}, f.connections.records[org])
}

// The request is the exchange's until the code is sent: cancelled before,
// nothing is sent and the same code and state connect later. From the send
// on, the exchange finishes on its own: Stripe spent the code and may have
// retired the connection's pair, and a statement cut short would end the
// database session, and with it the locks the exchange holds.
func TestExchangeAndItsRequest(t *testing.T) {
	t.Run("cancelled before the code is sent: nothing is sent, the state stays usable", func(t *testing.T) {
		f := newConnectFixture(t)
		state := f.authorize(t)
		before := maps.Clone(f.settings.stored)
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		f.vault.afterRead = cancel // the last read before the send

		_, err := f.connector.Exchange(ctx, f.cl, stripeConnector, "ac_1", state)

		require.ErrorIs(t, err, context.Canceled)
		require.Zero(t, f.stripe.exchanges, "the code is not sent")
		require.Nil(t, f.connections.states[hex.EncodeToString(digest(state))].UsedAt, "the state is not spent")
		require.Equal(t, before, f.settings.stored)
		require.Zero(t, f.vault.writes)

		f.vault.afterRead = nil
		_, err = f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)
		require.NoError(t, err, "the same code and state connect")
	})

	t.Run("cancelled once the code is sent: the exchange connects all the same", func(t *testing.T) {
		f := newConnectFixture(t)
		org := f.cl.OrganizationID()
		state := f.authorize(t)
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		f.core.onVerify = cancel

		_, err := f.connector.Exchange(ctx, f.cl, stripeConnector, "ac_1", state)

		require.NoError(t, err)
		require.ErrorIs(t, ctx.Err(), context.Canceled)
		require.Equal(t, tokenSet{AccessToken: "ek_test_1", RefreshToken: "rt_1", AccessTokenExpiresAt: f.now.Add(accessTokenLifetime)}, f.vault.sets[org])
		require.Equal(t, map[string]any{"connectionKind": "OAUTH", "livemode": false, "stripeAccountId": "acct_1", "autoFinalize": false},
			f.settings.stored)
		require.Equal(t, oauthRecord{AccountID: "acct_1"}, f.connections.records[org])
		require.Len(t, f.core.activated, 1)
	})
}

// A failed exchange puts back what it wrote before its transaction ends, so
// under the refresh lock still: a refresh or another exchange waiting for the
// lock never reads the half-written settings and tokens, nor has what it
// writes then overwritten by a late put-back.
func TestAFailedExchangePutsBackUnderTheLock(t *testing.T) {
	for name, fail := range map[string]func(f *connectFixture){
		"the activation refused": func(f *connectFixture) {
			f.core.activateErr = kaitenerrors.Conflict("ActivateConnector.EntitlementLimitReached", "Active connector limit reached for this organization")
		},
		"the database failing":   func(f *connectFixture) { f.connections.failUpsert = true },
		"the settings not saved": func(f *connectFixture) { f.settings.failWrite = true },
	} {
		t.Run(name, func(t *testing.T) {
			f := newConnectFixture(t)
			org := f.cl.OrganizationID()
			before := maps.Clone(f.settings.stored)
			state := f.authorize(t)
			fail(f)
			var changes, unlocked int
			probe := func() {
				changes++
				if !f.connections.refreshLockHeld(org) {
					unlocked++
				}
			}
			f.vault.onChange, f.settings.onChange = probe, probe

			_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)

			require.Error(t, err)
			require.GreaterOrEqual(t, changes, 3, "the writes, then the put-back")
			require.Zero(t, unlocked, "every write and every put-back happens under the lock")
			if !f.settings.failWrite {
				require.Equal(t, before, f.settings.stored)
			}
			require.False(t, f.vault.stored(org), "the new tokens are put back to none")
		})
	}
}

// A commit that fails once the exchange's function succeeded may have
// reached PostgreSQL, its answer lost: nothing is put back, so the tokens of a
// committed connection are never deleted. The state is spent all the same.
func TestACommitThatFailsPutsNothingBack(t *testing.T) {
	newTokens := func(f *connectFixture) tokenSet {
		return tokenSet{AccessToken: "ek_test_1", RefreshToken: "rt_1", AccessTokenExpiresAt: f.now.Add(accessTokenLifetime)}
	}
	oauth := map[string]any{"connectionKind": "OAUTH", "livemode": false, "stripeAccountId": "acct_1", "autoFinalize": false}

	t.Run("committed, its answer lost: the connection works", func(t *testing.T) {
		f := newConnectFixture(t)
		org := f.cl.OrganizationID()
		state := f.authorize(t)
		lost := errors.New("commit: connection reset by peer")
		f.connections.commitErr = lost

		_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)

		require.ErrorIs(t, err, lost)
		require.Equal(t, newTokens(f), f.vault.sets[org], "the committed connection's tokens stay")
		require.Equal(t, oauth, f.settings.stored)
		require.Equal(t, oauthRecord{AccountID: "acct_1"}, f.connections.records[org])
		require.NotNil(t, f.connections.states[hex.EncodeToString(digest(state))].UsedAt)
	})

	t.Run("rolled back: what was written stays, and a new connection mends it", func(t *testing.T) {
		f := newConnectFixture(t)
		org := f.cl.OrganizationID()
		state := f.authorize(t)
		f.connections.commitErr, f.connections.commitRolledBack = errors.New("commit: serialization failure"), true

		_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)

		require.Error(t, err)
		require.Equal(t, newTokens(f), f.vault.sets[org], "nothing is put back once the function returned")
		require.Equal(t, oauth, f.settings.stored)
		require.Empty(t, f.connections.records, "no record: the connection reads as not connected")

		f.connections.commitErr, f.connections.commitRolledBack = nil, false
		f.stripe.codes["ac_2"] = grant{AccessToken: "ek_test_2", RefreshToken: "rt_2", StripeUserID: "acct_1", Livemode: false}
		_, err = f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_2", f.authorize(t))
		require.NoError(t, err, "a new connection mends it")
		require.Equal(t, oauthRecord{AccountID: "acct_1"}, f.connections.records[org])
	})
}

// The refresh lock not obtained in time: the code is not sent, nothing is
// stored, and the state and the code are left usable, so the console's
// retry of the same code and state connects.
func TestExchangeWithoutTheRefreshLock(t *testing.T) {
	f := newConnectFixture(t)
	state := f.authorize(t)
	f.connections.lockErr = errLockTimeout
	before := maps.Clone(f.settings.stored)

	_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)

	c, status := apiCode(t, err)
	require.Equal(t, "ExchangeConnectorAuthorization.StorageUnavailable", c)
	require.Equal(t, http.StatusServiceUnavailable, status)
	require.Zero(t, f.stripe.exchanges, "the code is not spent")
	require.False(t, f.vault.stored(f.cl.OrganizationID()))
	require.Equal(t, before, f.settings.stored)
	require.Empty(t, f.connections.records)
	require.Empty(t, f.core.activated)
	require.Nil(t, f.connections.states[hex.EncodeToString(digest(state))].UsedAt, "the state is not spent")

	f.connections.lockErr = nil
	got, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)

	require.NoError(t, err, "the retry of the same code and state connects")
	require.True(t, got.Activated)
	require.Equal(t, oauthRecord{AccountID: "acct_1"}, f.connections.records[f.cl.OrganizationID()])
	require.Equal(t, 1, f.stripe.exchanges)
}

func TestExchangeEndsALoss(t *testing.T) {
	f := newConnectFixture(t)
	f.connections.activated = true
	f.connections.records[f.cl.OrganizationID()] = oauthRecord{AccountID: "acct_1", Lost: true}
	state := f.authorize(t)

	_, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)

	require.NoError(t, err)
	require.False(t, f.connections.records[f.cl.OrganizationID()].Lost)
	require.Equal(t, 1, f.connections.connected, "connected again, announced: activating did not, the connector being active")
}

// Two exchanges of one state: one connects, the other finds it used, and
// Stripe sees one code.
func TestConcurrentExchangesOfOneState(t *testing.T) {
	f := newConnectFixture(t)
	state := f.authorize(t)

	var wg sync.WaitGroup
	errs := make([]error, 2)
	for i := range errs {
		wg.Go(func() { _, errs[i] = f.connector.Exchange(context.Background(), f.cl, stripeConnector, "ac_1", state) })
	}
	wg.Wait()

	failures := 0
	for _, err := range errs {
		if err != nil {
			c, _ := apiCode(t, err)
			require.Equal(t, "ExchangeConnectorAuthorization.StateInvalid", c)
			failures++
		}
	}
	require.Equal(t, 1, failures)
	require.Equal(t, 1, f.stripe.exchanges)
}

func TestExchangeAnswersTheConnectionWhenTheStateCannotBeRead(t *testing.T) {
	f := newConnectFixture(t)
	f.core.stateErr = errors.New("read:organizations missing")
	state := f.authorize(t)

	got, err := f.connector.Exchange(t.Context(), f.cl, stripeConnector, "ac_1", state)

	require.NoError(t, err)
	require.Equal(t, "acct_1", got.OAuth.AccountID)
	require.Equal(t, "ACTIVE", got.OAuth.Status)
}
