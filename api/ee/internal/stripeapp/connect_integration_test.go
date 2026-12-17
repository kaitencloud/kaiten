package stripeapp

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/config"
	billingstripe "github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/stripe"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/stripe/stripefake"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/http/server"
	"github.com/kaitencloud/kaiten/api/internal/kaiten"
	"github.com/kaitencloud/kaiten/api/internal/platform/auth"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	"github.com/kaitencloud/kaiten/api/internal/platform/currentuser"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// The whole connection on Core in process: a user provisioned at first sign
// in, Core's connectors facade with its scope check, its licence and Vault
// refusals and its activation, the Stripe adapter checking the new token
// against the Stripe fake, and the record, the state and the events in
// Core's database.
func TestConnectionOnCore(t *testing.T) {
	pool := coreSchema(t)
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	defer cancel()
	dir := t.TempDir()
	t.Setenv("VAULT_ADDR", "")
	t.Setenv("VAULT_FAKE_FILE_PATH", filepath.Join(dir, "vault.json"))
	require.NoError(t, os.WriteFile(filepath.Join(dir, "key"), []byte("rk_test_App"), 0o600))

	stripeAPI := stripefake.New(t) // what the adapter calls with the new token
	tokenEndpoint := &codeServer{codes: map[string]grant{
		"ac_1": {AccessToken: "ek_test_Core1", RefreshToken: "rt_Core1", StripeUserID: "acct_Core1", Livemode: false},
	}}
	exchange := httptest.NewServer(tokenEndpoint)
	defer exchange.Close()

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
	srv, err := server.New(ctx, server.Dependencies{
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
	}, coreConfig)
	require.NoError(t, err)
	defer srv.Close()

	resolved, err := credentials.Resolve(ctx, bearer)
	require.NoError(t, err)
	cl, err := caller.Organization(resolved)
	require.NoError(t, err)
	org := cl.OrganizationID()

	out, err := connector.Authorize(ctx, cl, stripeConnector, false)
	require.NoError(t, err)
	link, err := url.Parse(out.AuthorizeURL)
	require.NoError(t, err)
	state := link.Query().Get("state")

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
	var apiErr *kaitenerrors.Error
	require.ErrorAs(t, err, &apiErr)
	require.Equal(t, "ExchangeConnectorAuthorization.StateInvalid", apiErr.Code)
}
