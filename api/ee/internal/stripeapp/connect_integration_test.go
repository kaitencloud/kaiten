package stripeapp

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/config"
	billingstripe "github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/stripe"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/stripe/stripefake"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/dogfooding"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/http/server"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/services"
	"github.com/kaitencloud/kaiten/api/internal/kaiten"
	connectorsettings "github.com/kaitencloud/kaiten/api/internal/modules/connectors/settings"
	"github.com/kaitencloud/kaiten/api/internal/platform/auth"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	"github.com/kaitencloud/kaiten/api/internal/platform/currentuser"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
)

// onCore is the whole connection on Core in process, for one organization
// signed in as its first user: a user provisioned at first sign in, Core's
// connectors facade with its scope check, its licence and Vault refusals and
// its activation, the token store and the connection bound, the Stripe
// adapter checking the new token against the Stripe fake, Stripe's token
// endpoint, which exchanges ac_1 once, and the record, the state and the
// events in Core's database.
type onCore struct {
	ctx       context.Context
	pool      *pgxpool.Pool
	vaultFile string
	app       *kaiten.Kaiten
	tokens    *Tokens
	connector *Connector
	stripeAPI *stripefake.Fake
	cl        caller.OrganizationCaller
}

const vaultBase = "kaiten/connectors"

// connectionOnCore starts it. reporter is the server's usage reporter, which
// sets the active-connector counter when it is a services.StockReporter; nil
// reports nothing.
func connectionOnCore(t *testing.T, reporter services.UsageReporter) *onCore {
	t.Helper()
	pool := coreSchema(t)
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	t.Cleanup(cancel)
	dir := t.TempDir()
	vaultFile := filepath.Join(dir, "vault.json")
	t.Setenv("VAULT_ADDR", "")
	t.Setenv("VAULT_FAKE_FILE_PATH", vaultFile)
	require.NoError(t, os.WriteFile(filepath.Join(dir, "key"), []byte("rk_test_App"), 0o600))

	stripeAPI := stripefake.New(t) // what the adapter calls with the new token
	tokenEndpoint := &codeServer{codes: map[string]grant{
		"ac_1": {AccessToken: "ek_test_Core1", RefreshToken: "rt_Core1", StripeUserID: "acct_Core1", Livemode: false},
	}}
	exchange := httptest.NewServer(tokenEndpoint)
	t.Cleanup(exchange.Close)

	cfg := Config{
		Test:        Mode{InstallURL: "https://marketplace.stripe.com/oauth/v2/test/authorize?client_id=ca_1", KeyFile: filepath.Join(dir, "key")},
		RedirectURI: "https://app.kaiten.sh/integrations/connectors/stripe/callback",
		APIBase:     exchange.URL,
	}
	tokens := NewTokens(cfg, pool, vaultBase, 5*time.Second)
	connector := NewConnector(cfg, pool, vaultBase, 5*time.Second)

	bearer, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"sub": "user_stripe_app", "kaiten_external_org_id": "org_stripe_app", "email": "owner@example.test",
	}).SignedString([]byte("synthetic-key"))
	require.NoError(t, err)
	var credentials *auth.OrganizationCredentials
	var app *kaiten.Kaiten
	var coreConfig config.Config
	coreConfig.Connectors.VaultBasePath = vaultBase
	deps := server.Dependencies{
		DB: pool, UserProvider: &currentuser.ContextUserProvider{},
		Stripe: billingstripe.Options{BaseURL: stripeAPI.URL(), HTTPClient: stripeAPI.Client(), OAuth: tokens},
		BindEditionCore: func(bound *kaiten.Kaiten, resolve func(auth.ProviderJWTVerifier) *auth.OrganizationCredentials) {
			app = bound
			connector.Bind(bound)
			credentials = resolve(func(_ context.Context, raw string) error {
				if raw != bearer {
					return fmt.Errorf("not the synthetic provider token")
				}
				return nil
			})
		},
	}
	if reporter != nil {
		deps.UsageReporter, deps.ConnectorEntitlements = reporter, services.AlwaysEntitled{}
	}
	srv, err := server.New(ctx, deps, coreConfig)
	require.NoError(t, err)
	t.Cleanup(srv.Close)

	resolved, err := credentials.Resolve(ctx, bearer)
	require.NoError(t, err)
	cl, err := caller.Organization(resolved)
	require.NoError(t, err)
	return &onCore{
		ctx: ctx, pool: pool, vaultFile: vaultFile, app: app,
		tokens: tokens, connector: connector, stripeAPI: stripeAPI, cl: cl,
	}
}

// authorize starts a connection in test mode and answers its state.
func (c *onCore) authorize(t *testing.T) string {
	t.Helper()
	out, err := c.connector.Authorize(c.ctx, c.cl, stripeConnector, false)
	require.NoError(t, err)
	link, err := url.Parse(out.AuthorizeURL)
	require.NoError(t, err)
	return link.Query().Get("state")
}

// connect authorizes and exchanges ac_1, and answers the state it used.
func (c *onCore) connect(t *testing.T) string {
	t.Helper()
	state := c.authorize(t)
	connected, err := c.connector.Exchange(c.ctx, c.cl, stripeConnector, "ac_1", state)
	require.NoError(t, err)
	require.True(t, connected.Activated)
	require.NotNil(t, connected.OAuth)
	require.Equal(t, "ACTIVE", connected.OAuth.Status)
	require.Equal(t, "acct_Core1", connected.OAuth.AccountID)
	return state
}

// vaultPaths is what the fake Vault holds, by path.
func (c *onCore) vaultPaths(t *testing.T) map[string]any {
	t.Helper()
	raw, err := os.ReadFile(c.vaultFile)
	require.NoError(t, err)
	var store map[string]any
	require.NoError(t, json.Unmarshal(raw, &store))
	return store
}

// scriptedCounter is the licensing authority's active-connector counter: it
// records each value set, and refuses the calls listed (1 is the first).
type scriptedCounter struct {
	services.NoopUsageReporter

	mu     sync.Mutex
	refuse []int
	limit  float64 // a value above it is refused too; negative for none
	values []float64
}

func (c *scriptedCounter) SetUsage(_ context.Context, _ uuid.UUID, slug string, value float64) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if slug != dogfooding.ConnectorEntitlementSlug {
		return nil
	}
	c.values = append(c.values, value)
	if slices.Contains(c.refuse, len(c.values)) || (c.limit >= 0 && value > c.limit) {
		return fmt.Errorf("enforce %q limit: %w", slug, dogfooding.ErrThresholdExceeded)
	}
	return nil
}

func (c *scriptedCounter) set() []float64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	return slices.Clone(c.values)
}

func apiErrorOf(t *testing.T, err error) *kaitenerrors.Error {
	t.Helper()
	var apiErr *kaitenerrors.Error
	require.ErrorAs(t, err, &apiErr)
	return apiErr
}

func TestConnectionOnCore(t *testing.T) {
	c := connectionOnCore(t, nil)
	org := c.cl.OrganizationID()

	state := c.connect(t)

	probes := c.stripeAPI.CallsOf(stripefake.OpListCustomers)
	require.Len(t, probes, 1, "the adapter checked the new token")
	require.Equal(t, "Bearer ek_test_Core1", probes[0].Authorization)

	var connectedBy uuid.UUID
	require.NoError(t, c.pool.QueryRow(c.ctx,
		`SELECT connected_by FROM organization_connector_oauth WHERE organization_id = $1 AND status = 'ACTIVE'`, org).Scan(&connectedBy))
	require.Equal(t, c.cl.UserID(), connectedBy)
	var payload []byte
	require.NoError(t, c.pool.QueryRow(c.ctx,
		`SELECT data FROM outbox_events WHERE organization_id = $1 AND event_name = 'BILLING_PROVIDER_CONNECTED'`, org).Scan(&payload))
	var announced map[string]any
	require.NoError(t, json.Unmarshal(payload, &announced))
	require.Equal(t, "OAUTH", announced["connectionKind"])

	token, err := c.tokens.AccessToken(c.ctx, org)
	require.NoError(t, err)
	require.Equal(t, "ek_test_Core1", token, "the token store serves what the exchange stored")

	_, err = c.connector.Exchange(c.ctx, c.cl, stripeConnector, "ac_1", state)
	require.Equal(t, "ExchangeConnectorAuthorization.StateInvalid", apiErrorOf(t, err).Code)
}

// An organization with no room for one more active connector is refused
// before it is sent to Stripe: no state is issued.
func TestAuthorizeStopsAtTheConnectorLimit(t *testing.T) {
	counter := &scriptedCounter{limit: 0}
	c := connectionOnCore(t, counter)

	_, err := c.connector.Authorize(c.ctx, c.cl, stripeConnector, false)

	apiErr := apiErrorOf(t, err)
	require.Equal(t, "CreateConnectorAuthorization.EntitlementLimitReached", apiErr.Code)
	require.Equal(t, http.StatusConflict, apiErr.HTTPStatus())
	var states int
	require.NoError(t, c.pool.QueryRow(c.ctx, `SELECT count(*) FROM connector_authorization_state`).Scan(&states))
	require.Zero(t, states)
	require.Equal(t, []float64{1}, counter.set(), "refused: nothing to set back")
}

// The limit reached between the check and the activation (another connector
// activated meanwhile): the exchange, which spent the code and wrote the
// tokens and the settings, leaves nothing of them behind.
func TestExchangeRefusedAtActivationLeavesNothingHalfWritten(t *testing.T) {
	// The authorization's check and the exchange's each set 1 and back to 0;
	// the activation's 1 is refused.
	counter := &scriptedCounter{limit: -1, refuse: []int{5}}
	c := connectionOnCore(t, counter)
	org := c.cl.OrganizationID()
	state := c.authorize(t)

	_, err := c.connector.Exchange(c.ctx, c.cl, stripeConnector, "ac_1", state)

	apiErr := apiErrorOf(t, err)
	require.Equal(t, "ExchangeConnectorAuthorization.EntitlementLimitReached", apiErr.Code)
	require.Equal(t, http.StatusConflict, apiErr.HTTPStatus())
	require.Equal(t, []float64{1, 0, 1, 0, 1}, counter.set())

	var records, activations int
	require.NoError(t, c.pool.QueryRow(c.ctx,
		`SELECT count(*) FROM organization_connector_oauth WHERE organization_id = $1`, org).Scan(&records))
	require.NoError(t, c.pool.QueryRow(c.ctx,
		`SELECT count(*) FROM organization_connector WHERE organization_id = $1`, org).Scan(&activations))
	require.Zero(t, records, "no record")
	require.Zero(t, activations, "no activation")
	var used bool
	require.NoError(t, c.pool.QueryRow(c.ctx,
		`SELECT used_at IS NOT NULL FROM connector_authorization_state WHERE organization_id = $1`, org).Scan(&used))
	require.True(t, used, "the code is spent at Stripe: so is the state")

	_, err = connectorsettings.NewStore(vaultBase).Get(c.ctx, org, stripeConnector)
	require.True(t, errors.Is(err, connectorsettings.ErrNotFound), "no settings: %v", err)
	_, found, err := (&vaultTokens{basePath: vaultBase, connector: stripeConnector}).Read(c.ctx, org)
	require.NoError(t, err)
	require.False(t, found, "no token set")
}

// probedVault is a token vault that runs probe as each write or deletion is
// asked.
type probedVault struct {
	tokenVault
	probe func()
}

func (v probedVault) Write(ctx context.Context, org uuid.UUID, set tokenSet) error {
	v.probe()
	return v.tokenVault.Write(ctx, org, set)
}

func (v probedVault) Delete(ctx context.Context, org uuid.UUID) error {
	v.probe()
	return v.tokenVault.Delete(ctx, org)
}

// probedSettings is the settings store, likewise.
type probedSettings struct {
	settingsStore
	probe func()
}

func (s probedSettings) Replace(ctx context.Context, org uuid.UUID, connector string, settings map[string]any) error {
	s.probe()
	return s.settingsStore.Replace(ctx, org, connector, settings)
}

func (s probedSettings) Delete(ctx context.Context, org uuid.UUID, connector string) error {
	s.probe()
	return s.settingsStore.Delete(ctx, org, connector)
}

// The same refusal at the activation, on Core's database: the exchange writes
// the tokens and the settings, and puts them back, under the refresh lock,
// which a refresh asking for it meanwhile finds held. No refresh or other
// exchange reads them half written, or has what it writes once the lock is
// free overwritten by a late put-back.
func TestAFailedExchangePutsBackUnderTheRefreshLockOnCore(t *testing.T) {
	counter := &scriptedCounter{limit: -1, refuse: []int{5}}
	c := connectionOnCore(t, counter)
	org := c.cl.OrganizationID()
	state := c.authorize(t)
	var held []bool
	probe := func() {
		err := ledgerOn(c.pool, 100*time.Millisecond).Locked(context.WithoutCancel(c.ctx), org, func(context.Context) error { return nil })
		held = append(held, errors.Is(err, errLockTimeout))
	}
	c.connector.vault = probedVault{tokenVault: c.connector.vault, probe: probe}
	c.connector.settings = probedSettings{settingsStore: c.connector.settings, probe: probe}

	_, err := c.connector.Exchange(c.ctx, c.cl, stripeConnector, "ac_1", state)

	require.Equal(t, "ExchangeConnectorAuthorization.EntitlementLimitReached", apiErrorOf(t, err).Code)
	require.Equal(t, []bool{true, true, true, true}, held,
		"the tokens and the settings written, then the settings and the tokens put back, each under the lock")
	_, found, err := (&vaultTokens{basePath: vaultBase, connector: stripeConnector}).Read(c.ctx, org)
	require.NoError(t, err)
	require.False(t, found, "no token set")
	require.NoError(t, ledgerOn(c.pool, 100*time.Millisecond).Locked(c.ctx, org, func(context.Context) error { return nil }),
		"free once the exchange ended")
}

// statementInFlight is the connection's database, whose Activated runs a
// statement that lasts, and runs during while it does.
type statementInFlight struct {
	connections
	db     *pgConnections
	during func()
}

func (s statementInFlight) Activated(ctx context.Context, org uuid.UUID, connector string) (bool, error) {
	timer := time.AfterFunc(20*time.Millisecond, s.during)
	defer timer.Stop()
	if _, err := s.db.uof.DBTX(ctx).Exec(ctx, `SELECT pg_sleep(0.2)`); err != nil {
		return false, err
	}
	return s.connections.Activated(ctx, org, connector)
}

// A request cancelled while one of the exchange's statements runs, once the
// code is sent and the tokens and the settings written: pgx would end the
// session, and with it the refresh lock and the state's row lock. The
// exchange no longer stops with its request from the send on, so the
// statement finishes, and the exchange either puts back under the lock or
// connects.
func TestARequestCancelledDuringAStatementOnCore(t *testing.T) {
	t.Run("refused at the activation: the put-back is under the lock", func(t *testing.T) {
		counter := &scriptedCounter{limit: -1, refuse: []int{5}}
		c := connectionOnCore(t, counter)
		org := c.cl.OrganizationID()
		state := c.authorize(t)
		var held []bool
		probe := func() {
			err := ledgerOn(c.pool, 100*time.Millisecond).Locked(context.WithoutCancel(c.ctx), org, func(context.Context) error { return nil })
			held = append(held, errors.Is(err, errLockTimeout))
		}
		c.connector.vault = probedVault{tokenVault: c.connector.vault, probe: probe}
		c.connector.settings = probedSettings{settingsStore: c.connector.settings, probe: probe}
		request, cancel := context.WithCancel(c.ctx)
		defer cancel()
		db := c.connector.connections.(*pgConnections)
		c.connector.connections = statementInFlight{connections: db, db: db, during: cancel}

		_, err := c.connector.Exchange(request, c.cl, stripeConnector, "ac_1", state)

		require.Equal(t, "ExchangeConnectorAuthorization.EntitlementLimitReached", apiErrorOf(t, err).Code)
		require.ErrorIs(t, request.Err(), context.Canceled, "the request was cancelled during the statement")
		require.Equal(t, []bool{true, true, true, true}, held,
			"the tokens and the settings written, then the settings and the tokens put back, each under the lock")
		_, found, err := (&vaultTokens{basePath: vaultBase, connector: stripeConnector}).Read(c.ctx, org)
		require.NoError(t, err)
		require.False(t, found, "no token set")
		var used bool
		require.NoError(t, c.pool.QueryRow(c.ctx,
			`SELECT used_at IS NOT NULL FROM connector_authorization_state WHERE organization_id = $1`, org).Scan(&used))
		require.True(t, used, "the code is spent at Stripe: so is the state")
	})

	t.Run("nothing refused: the exchange connects", func(t *testing.T) {
		c := connectionOnCore(t, nil)
		org := c.cl.OrganizationID()
		state := c.authorize(t)
		request, cancel := context.WithCancel(c.ctx)
		defer cancel()
		db := c.connector.connections.(*pgConnections)
		c.connector.connections = statementInFlight{connections: db, db: db, during: cancel}

		_, err := c.connector.Exchange(request, c.cl, stripeConnector, "ac_1", state)

		require.NoError(t, err)
		require.ErrorIs(t, request.Err(), context.Canceled, "the request was cancelled during the statement")
		var status string
		require.NoError(t, c.pool.QueryRow(c.ctx,
			`SELECT status FROM organization_connector_oauth WHERE organization_id = $1`, org).Scan(&status))
		require.Equal(t, "ACTIVE", status, "committed")
		token, err := c.tokens.AccessToken(c.ctx, org)
		require.NoError(t, err)
		require.Equal(t, "ek_test_Core1", token)
	})
}

// Deleting the organization, as the Platform API, the admin CLI and Clerk's
// webhook all do, deletes what the connection kept in Vault: the settings
// through Core, the tokens through the token store. Vault down, the
// organization is deleted all the same.
func TestDeletingTheOrganizationForgetsTheConnection(t *testing.T) {
	t.Run("its settings and its tokens leave Vault", func(t *testing.T) {
		c := connectionOnCore(t, nil)
		org := c.cl.OrganizationID()
		c.connect(t)
		settings := vaultBase + "/" + org.String() + "/" + stripeConnector + "/settings"
		tokens := vaultBase + "/" + org.String() + "/" + stripeConnector + "/oauth"
		require.Contains(t, c.vaultPaths(t), settings)
		require.Contains(t, c.vaultPaths(t), tokens)

		require.NoError(t, c.app.Platform().DeleteOrganization(c.ctx, caller.LocalPlatform(scope.AllScopes()), org))

		stored := c.vaultPaths(t)
		require.NotContains(t, stored, settings)
		require.NotContains(t, stored, tokens)
		var records int
		require.NoError(t, c.pool.QueryRow(c.ctx, `SELECT count(*) FROM organization_connector_oauth WHERE organization_id = $1`, org).Scan(&records))
		require.Zero(t, records)
	})

	t.Run("Vault down, the organization is deleted all the same", func(t *testing.T) {
		c := connectionOnCore(t, nil)
		org := c.cl.OrganizationID()
		c.connect(t)
		t.Setenv("VAULT_FAKE_FILE_PATH", t.TempDir()) // a directory: every Vault call fails

		require.NoError(t, c.app.Platform().DeleteOrganization(c.ctx, caller.LocalPlatform(scope.AllScopes()), org))

		var organizations int
		require.NoError(t, c.pool.QueryRow(c.ctx, `SELECT count(*) FROM organization WHERE id = $1`, org).Scan(&organizations))
		require.Zero(t, organizations)
	})
}
