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
)

// onCore is the connection on Core in process, for one organization signed in
// as its first user: Core's server with the token store and the connection
// bound, the Stripe fake the adapter calls and Stripe's token endpoint, which
// exchanges ac_1 once.
type onCore struct {
	pool      *pgxpool.Pool
	connector *Connector
	tokens    *Tokens
	stripeAPI *stripefake.Fake
	cl        caller.OrganizationCaller
	vaultBase string
}

// connectionOnCore starts it. reporter is the server's usage reporter, which
// sets the active-connector counter when it is a services.StockReporter; nil
// reports nothing.
func connectionOnCore(t *testing.T, ctx context.Context, reporter services.UsageReporter) *onCore {
	t.Helper()
	pool := coreSchema(t)
	dir := t.TempDir()
	t.Setenv("VAULT_ADDR", "")
	t.Setenv("VAULT_FAKE_FILE_PATH", filepath.Join(dir, "vault.json"))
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
	const vaultBase = "kaiten/connectors"
	tokens := NewTokens(cfg, pool, vaultBase, 5*time.Second)
	connector := NewConnector(cfg, pool, vaultBase, 5*time.Second)

	bearer, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"sub": "user_stripe_app", "kaiten_external_org_id": "org_stripe_app", "email": "owner@example.test",
	}).SignedString([]byte("synthetic-key"))
	require.NoError(t, err)
	var credentials *auth.OrganizationCredentials
	var coreConfig config.Config
	coreConfig.Connectors.VaultBasePath = vaultBase
	deps := server.Dependencies{
		DB: pool, UserProvider: &currentuser.ContextUserProvider{},
		Stripe: billingstripe.Options{BaseURL: stripeAPI.URL(), HTTPClient: stripeAPI.Client(), OAuth: tokens},
		BindEditionCore: func(app *kaiten.Kaiten, resolve func(auth.ProviderJWTVerifier) *auth.OrganizationCredentials) {
			connector.Bind(app)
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
	return &onCore{pool: pool, connector: connector, tokens: tokens, stripeAPI: stripeAPI, cl: cl, vaultBase: vaultBase}
}

// authorize starts a connection in test mode and answers its state.
func (o *onCore) authorize(t *testing.T, ctx context.Context) string {
	t.Helper()
	out, err := o.connector.Authorize(ctx, o.cl, stripeConnector, false)
	require.NoError(t, err)
	link, err := url.Parse(out.AuthorizeURL)
	require.NoError(t, err)
	return link.Query().Get("state")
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

// The whole connection on Core in process: a user provisioned at first sign
// in, Core's connectors facade with its scope check, its licence and Vault
// refusals and its activation, the Stripe adapter checking the new token
// against the Stripe fake, and the record, the state and the events in
// Core's database.
func TestConnectionOnCore(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	defer cancel()
	core := connectionOnCore(t, ctx, nil)
	pool, connector, tokens, stripeAPI, cl := core.pool, core.connector, core.tokens, core.stripeAPI, core.cl
	org := cl.OrganizationID()
	state := core.authorize(t, ctx)

	connected, err := connector.Exchange(ctx, cl, stripeConnector, "ac_1", state)
	require.NoError(t, err)

	require.True(t, connected.Activated)
	require.NotNil(t, connected.OAuth)
	require.Equal(t, "ACTIVE", connected.OAuth.Status)
	require.Equal(t, "acct_Core1", connected.OAuth.AccountID)
	probes := stripeAPI.CallsOf(stripefake.OpListCustomers)
	require.Len(t, probes, 1, "the adapter checked the new token")
	require.Equal(t, "Bearer ek_test_Core1", probes[0].Authorization)

	var connectedBy uuid.UUID
	require.NoError(t, pool.QueryRow(ctx,
		`SELECT connected_by FROM organization_connector_oauth WHERE organization_id = $1 AND status = 'ACTIVE'`, org).Scan(&connectedBy))
	require.Equal(t, cl.UserID(), connectedBy)
	var payload []byte
	require.NoError(t, pool.QueryRow(ctx,
		`SELECT data FROM outbox_events WHERE organization_id = $1 AND event_name = 'BILLING_PROVIDER_CONNECTED'`, org).Scan(&payload))
	var announced map[string]any
	require.NoError(t, json.Unmarshal(payload, &announced))
	require.Equal(t, "OAUTH", announced["connectionKind"])

	token, err := tokens.AccessToken(ctx, org)
	require.NoError(t, err)
	require.Equal(t, "ek_test_Core1", token, "the token store serves what the exchange stored")

	_, err = connector.Exchange(ctx, cl, stripeConnector, "ac_1", state)
	require.Equal(t, "ExchangeConnectorAuthorization.StateInvalid", apiErrorOf(t, err).Code)
}

// An organization with no room for one more active connector is refused
// before it is sent to Stripe: no state is issued.
func TestAuthorizeStopsAtTheConnectorLimit(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	defer cancel()
	counter := &scriptedCounter{limit: 0}
	core := connectionOnCore(t, ctx, counter)

	_, err := core.connector.Authorize(ctx, core.cl, stripeConnector, false)

	apiErr := apiErrorOf(t, err)
	require.Equal(t, "CreateConnectorAuthorization.EntitlementLimitReached", apiErr.Code)
	require.Equal(t, http.StatusConflict, apiErr.HTTPStatus())
	var states int
	require.NoError(t, core.pool.QueryRow(ctx, `SELECT count(*) FROM connector_authorization_state`).Scan(&states))
	require.Zero(t, states)
	require.Equal(t, []float64{1}, counter.set(), "refused: nothing to set back")
}

// The limit reached between the check and the activation (another connector
// activated meanwhile): the exchange, which spent the code and wrote the
// tokens and the settings, leaves nothing of them behind.
func TestExchangeRefusedAtActivationLeavesNothingHalfWritten(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	defer cancel()
	// The authorization's check and the exchange's each set 1 and back to 0;
	// the activation's 1 is refused.
	counter := &scriptedCounter{limit: -1, refuse: []int{5}}
	core := connectionOnCore(t, ctx, counter)
	org := core.cl.OrganizationID()
	state := core.authorize(t, ctx)

	_, err := core.connector.Exchange(ctx, core.cl, stripeConnector, "ac_1", state)

	apiErr := apiErrorOf(t, err)
	require.Equal(t, "ExchangeConnectorAuthorization.EntitlementLimitReached", apiErr.Code)
	require.Equal(t, http.StatusConflict, apiErr.HTTPStatus())
	require.Equal(t, []float64{1, 0, 1, 0, 1}, counter.set())

	var records, activations int
	require.NoError(t, core.pool.QueryRow(ctx,
		`SELECT count(*) FROM organization_connector_oauth WHERE organization_id = $1`, org).Scan(&records))
	require.NoError(t, core.pool.QueryRow(ctx,
		`SELECT count(*) FROM organization_connector WHERE organization_id = $1`, org).Scan(&activations))
	require.Zero(t, records, "no record")
	require.Zero(t, activations, "no activation")
	var used bool
	require.NoError(t, core.pool.QueryRow(ctx,
		`SELECT used_at IS NOT NULL FROM connector_authorization_state WHERE organization_id = $1`, org).Scan(&used))
	require.True(t, used, "the code is spent at Stripe: so is the state")

	_, err = connectorsettings.NewStore(core.vaultBase).Get(ctx, org, stripeConnector)
	require.True(t, errors.Is(err, connectorsettings.ErrNotFound), "no settings: %v", err)
	_, found, err := (&vaultTokens{basePath: core.vaultBase, connector: stripeConnector}).Read(ctx, org)
	require.NoError(t, err)
	require.False(t, found, "no token set")
}
