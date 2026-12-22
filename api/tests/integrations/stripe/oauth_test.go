package stripe_test

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/provider"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/stripe/stripefake"
	billingdb "github.com/kaitencloud/kaiten/api/internal/modules/billing/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/billing/invoices"
	"github.com/kaitencloud/kaiten/api/internal/modules/connectors/attio"
	connectorschema "github.com/kaitencloud/kaiten/api/internal/modules/connectors/schema"
	connectorsettings "github.com/kaitencloud/kaiten/api/internal/modules/connectors/settings"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

// oauthTokens stands for the Cloud edition's token store (CR-003): one access
// token, offered in test mode. A test changes the token as a new exchange
// would, and watches what it is asked to forget.
type oauthTokens struct {
	mu        sync.Mutex
	token     string
	forgotten []forgotten
	// forget, when a test sets it, is what Forget does once it noted the
	// call.
	forget func(ctx context.Context, organizationID uuid.UUID) error
}

// forgotten is one Forget: the organization, and the Stripe settings stored
// when it was asked (nil when there were none).
type forgotten struct {
	organizationID uuid.UUID
	stored         map[string]any
}

var tokens = &oauthTokens{token: "ek_test_OAuth1"}

func (s *oauthTokens) AccessToken(context.Context, uuid.UUID) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.token, nil
}

func (s *oauthTokens) Renew(ctx context.Context, organizationID uuid.UUID, _ string) (string, error) {
	return s.AccessToken(ctx, organizationID)
}

func (*oauthTokens) Modes() provider.OAuthModes { return provider.OAuthModes{Live: false, Test: true} }

func (s *oauthTokens) Forget(ctx context.Context, organizationID uuid.UUID) error {
	stored, err := connectorsettings.NewStore("kaiten/connectors").Get(ctx, organizationID, connector)
	if errors.Is(err, connectorsettings.ErrNotFound) {
		stored, err = nil, nil
	}
	if err != nil {
		return err
	}
	s.mu.Lock()
	s.forgotten = append(s.forgotten, forgotten{organizationID: organizationID, stored: stored})
	forget := s.forget
	s.mu.Unlock()
	if forget != nil {
		return forget(ctx, organizationID)
	}
	return nil
}

// forgetWith makes Forget do forget, for the test.
func (s *oauthTokens) forgetWith(t *testing.T, forget func(ctx context.Context, organizationID uuid.UUID) error) {
	t.Helper()
	s.mu.Lock()
	s.forget = forget
	s.mu.Unlock()
	t.Cleanup(func() {
		s.mu.Lock()
		s.forget = nil
		s.mu.Unlock()
	})
}

// watchForgets answers what the token store is asked to forget from now on.
func (s *oauthTokens) watchForgets(t *testing.T) func() []forgotten {
	t.Helper()
	reset := func() {
		s.mu.Lock()
		s.forgotten = nil
		s.mu.Unlock()
	}
	reset()
	t.Cleanup(reset)
	return func() []forgotten {
		s.mu.Lock()
		defer s.mu.Unlock()
		return slices.Clone(s.forgotten)
	}
}

func (s *oauthTokens) set(t *testing.T, token string) {
	t.Helper()
	s.mu.Lock()
	previous := s.token
	s.token = token
	s.mu.Unlock()
	t.Cleanup(func() {
		s.mu.Lock()
		s.token = previous
		s.mu.Unlock()
	})
}

const oauthAccount = "acct_OAuth1"

// asOAuth makes the organization's Stripe connection OAUTH, as the Cloud
// edition's exchange will: OAUTH settings replacing the key's in Vault (a
// merging write would keep the key), then the record.
func asOAuth(t *testing.T, organizationID uuid.UUID) {
	t.Helper()
	require.NoError(t, connectorsettings.NewStore("kaiten/connectors").Replace(t.Context(), organizationID, connector, map[string]any{
		"connectionKind": "OAUTH", "livemode": false, "stripeAccountId": oauthAccount, "autoFinalize": true,
	}))
	_, err := testServer.Dependencies.DB.Exec(t.Context(),
		`INSERT INTO organization_connector_oauth (organization_id, connector_name, external_account_id, livemode, connected_by)
		 VALUES ($1, $2, $3, false, $4)`, organizationID, connector, oauthAccount, testDb.DefaultData.UserID)
	require.NoError(t, err)
}

// setLost marks the connection lost, or active again, as the token store and
// a new exchange will.
func setLost(t *testing.T, organizationID uuid.UUID, lost bool) {
	t.Helper()
	query := `UPDATE organization_connector_oauth SET status = 'ACTIVE', lost_at = NULL, lost_reason = NULL, updated_at = now()
	          WHERE organization_id = $1 AND connector_name = $2`
	if lost {
		query = `UPDATE organization_connector_oauth SET status = 'LOST', lost_at = now(), lost_reason = 'REFRESH_REFUSED', updated_at = now()
		         WHERE organization_id = $1 AND connector_name = $2`
	}
	tag, err := testServer.Dependencies.DB.Exec(t.Context(), query, organizationID, connector)
	require.NoError(t, err)
	require.Equal(t, int64(1), tag.RowsAffected())
}

// nextPushAt is when the push queue holds the invoice due.
func nextPushAt(t *testing.T, id uuid.UUID) *time.Time {
	t.Helper()
	var at *time.Time
	require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
		`SELECT next_push_at FROM instance_invoice WHERE id = $1`, id).Scan(&at))
	return at
}

func connectorState(t *testing.T) connectorschema.ConnectorState {
	t.Helper()
	return commonfixture.AssertJSONResponse[connectorschema.ConnectorState](t,
		call(t, "GET", "/api/connectors/"+connector+"/state", nil), fiber.StatusOK)
}

// CR-003: an OAUTH connection works on its access token while its record is
// ACTIVE. Once LOST, nothing is pushed or read, no attempt is counted, and
// every surface says so; a new exchange brings it back.
func TestOAuthConnection(t *testing.T) {
	fresh(t)
	org := testDb.DefaultData.OrganizationID
	connect(t, nil)
	asOAuth(t, org)

	stripe := capabilities(t)
	require.True(t, stripe.Connected)
	require.Equal(t, provider.ConnectionOAuth, *stripe.ConnectionKind)
	require.False(t, stripe.ConnectionLost)
	require.NotNil(t, stripe.OAuth)
	require.True(t, stripe.OAuth.Test)
	require.False(t, stripe.OAuth.Live)
	state := connectorState(t)
	require.NotNil(t, state.OAuth)
	require.Equal(t, "ACTIVE", state.OAuth.Status)
	require.Equal(t, oauthAccount, state.OAuth.AccountID)

	// The ACTIVATION's draft is held in flight long enough to lose the
	// connection under it.
	fake.Delay(stripefake.OpCreateInvoice, 500*time.Millisecond)
	started := subscribe(t, newSold(t, "oauth"))
	for _, c := range fake.Calls() {
		if c.Op != stripefake.OpListCustomers || c.Authorization != "Bearer "+testKey {
			require.Equal(t, "Bearer ek_test_OAuth1", c.Authorization, "%s uses the access token", c.Op)
		}
	}

	setLost(t, org, true)
	fake.RejectKey("ek_test_OAuth1", http.StatusBadRequest, "invalid_request_error", "parameter_invalid", "refused")

	// Whatever the push in flight did, the queue stops trying.
	time.Sleep(900 * time.Millisecond)
	settled := invoice(t, started.ActivationInvoice.ID)
	due := nextPushAt(t, started.ActivationInvoice.ID)
	calls := len(fake.Calls())
	time.Sleep(time.Second)
	waited := invoice(t, started.ActivationInvoice.ID)
	require.NotEqual(t, "PUSHED", waited.Status)
	require.Equal(t, settled.Provider.PushAttempts, waited.Provider.PushAttempts, "no attempt is counted while the connection is lost")
	require.Len(t, fake.Calls(), calls, "and Stripe is not called")
	require.NotNil(t, due)
	require.Equal(t, due, nextPushAt(t, started.ActivationInvoice.ID),
		"nor is it claimed and given back at every pass: the batch leaves it out")

	stripe = capabilities(t)
	require.False(t, stripe.Connected)
	require.True(t, stripe.ConnectionLost)
	require.Equal(t, provider.ConnectionOAuth, *stripe.ConnectionKind)
	require.Nil(t, stripe.Livemode)
	state = connectorState(t)
	require.Equal(t, "LOST", state.OAuth.Status)
	require.Equal(t, "REFRESH_REFUSED", *state.OAuth.LostReason)
	require.NotNil(t, state.OAuth.LostAt)
	require.True(t, state.Activated, "a lost connection is not a deactivation")

	later := newSold(t, "later")
	refused := problem(t, fiber.StatusUnprocessableEntity, "POST", "/api/instances/"+later.instance.Slug+"/billing",
		map[string]any{"basePriceId": later.monthly.ID, "providerKind": "STRIPE"})
	require.Equal(t, "SubscribeInstance.ProviderNotConnected", refused.Code)
	require.Equal(t, map[string]any{"reason": "CONNECTION_LOST"}, refused.Errors[0].Value)
	require.Equal(t, "SyncProvider.NotConnected", problem(t, fiber.StatusConflict, "POST", "/api/billing/sync", nil).Code)

	// A new exchange: the record is active again, with a new token.
	setLost(t, org, false)
	tokens.set(t, "ek_test_OAuth2")
	fake.Delay(stripefake.OpCreateInvoice, 0)
	pushed := waitFor(t, started.ActivationInvoice.ID, func(i invoices.Invoice) bool { return i.Status == "PUSHED" },
		"the queue pushes it at its first pass once connected again, with no retry asked")
	require.Equal(t, []string{deref(pushed.Provider.ExternalInvoiceID)},
		fake.Invoices(stripefake.DefaultAccount, started.ActivationInvoice.ID.String()), "exactly one Stripe invoice")
	require.True(t, capabilities(t).Connected)
}

// CR-003: the push batch leaves out an organization whose connection to the
// connector of the invoice's provider is lost, so that its invoices do not
// take the batch from the other organizations' at every pass. The claim is
// read in a transaction rolled back, past any lease.
func TestALostConnectionLeavesTheBatch(t *testing.T) {
	fresh(t)
	org := testDb.DefaultData.OrganizationID
	connect(t, nil)
	asOAuth(t, org)
	fake.Delay(stripefake.OpCreateInvoice, 500*time.Millisecond)
	started := subscribe(t, newSold(t, "batch"))
	setLost(t, org, true)
	fake.RejectKey("ek_test_OAuth1", http.StatusBadRequest, "invalid_request_error", "parameter_invalid", "refused")
	time.Sleep(900 * time.Millisecond)
	id := started.ActivationInvoice.ID
	require.NotEqual(t, "PUSHED", invoice(t, id).Status, "still in the queue")

	stripeBinding := [2][]string{{connector}, {"STRIPE"}}
	claimed := func(t *testing.T, binding [2][]string, prepare func(tx pgx.Tx)) bool {
		t.Helper()
		tx, err := testServer.Dependencies.DB.Begin(t.Context())
		require.NoError(t, err)
		defer func() { _ = tx.Rollback(context.WithoutCancel(t.Context())) }()
		if prepare != nil {
			prepare(tx)
		}
		now := time.Now().UTC().Add(11 * time.Minute)
		ids, err := billingdb.New(tx).ClaimPushBatch(t.Context(), billingdb.ClaimPushBatchParams{
			LeaseUntil: invoices.Timestamp(now.Add(10 * time.Minute)), Now: invoices.Timestamp(now), Kinds: []string{"STRIPE"},
			ConnectorNames: binding[0], ConnectorKinds: binding[1], Batch: 50,
		})
		require.NoError(t, err)
		return slices.Contains(ids, id)
	}
	exec := func(tx pgx.Tx, query string, args ...any) {
		_, err := tx.Exec(t.Context(), query, args...)
		require.NoError(t, err)
	}
	active := func(tx pgx.Tx) {
		exec(tx, `UPDATE organization_connector_oauth SET status = 'ACTIVE', lost_at = NULL, lost_reason = NULL
		          WHERE organization_id = $1 AND connector_name = $2`, org, connector)
	}

	require.False(t, claimed(t, stripeBinding, nil), "the lost organization's invoice is left out")
	require.True(t, claimed(t, stripeBinding, active), "and claimed once the connection is active again")
	require.True(t, claimed(t, stripeBinding, func(tx pgx.Tx) {
		active(tx)
		exec(tx, `INSERT INTO connector (name, version, settings_schema) VALUES ($1, '1.0.0', '{}'::jsonb) ON CONFLICT (name) DO NOTHING`, attio.Name)
		exec(tx, `INSERT INTO organization_connector_oauth (organization_id, connector_name, external_account_id, livemode, status, lost_at, lost_reason)
		          VALUES ($1, $2, 'acct_other', false, 'LOST', now(), 'REFRESH_REFUSED')`, org, attio.Name)
	}), "a lost connection of another connector holds nothing back")
	require.True(t, claimed(t, [2][]string{{}, {}}, nil), "a provider no connector activates is claimed as before")
}

// warnings records what is logged at warn and above while a test runs. The
// push job logs on its own goroutine, so the handler is safe for concurrent
// use.
type warnings struct {
	mu      sync.Mutex
	records []slog.Record
}

func recordWarnings(t *testing.T) *warnings {
	t.Helper()
	w := &warnings{}
	previous := slog.Default()
	slog.SetDefault(slog.New(w))
	t.Cleanup(func() { slog.SetDefault(previous) })
	return w
}

func (w *warnings) Enabled(_ context.Context, level slog.Level) bool { return level >= slog.LevelWarn }

func (w *warnings) Handle(_ context.Context, r slog.Record) error {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.records = append(w.records, r.Clone())
	return nil
}

func (w *warnings) WithAttrs([]slog.Attr) slog.Handler { return w }

func (w *warnings) WithGroup(string) slog.Handler { return w }

// leftOut answers the due invoices the last pass that named the organization
// said it left out for a lost connection; zero when none named it.
func (w *warnings) leftOut(organizationID uuid.UUID) int64 {
	w.mu.Lock()
	defer w.mu.Unlock()
	var count int64
	for _, r := range w.records {
		if r.Message != "invoice push leaves out the due invoices of organizations whose provider connection is lost" {
			continue
		}
		var invoices int64
		var named bool
		r.Attrs(func(a slog.Attr) bool {
			switch a.Key {
			case "invoices":
				invoices = a.Value.Int64()
			case "organization_ids":
				ids, _ := a.Value.Any().([]string)
				named = slices.Contains(ids, organizationID.String())
			}
			return true
		})
		if named {
			count = invoices
		}
	}
	return count
}

// CR-003 §6: a key stored over a lost connection brings the organization's
// invoices back into the push batch, even when the token store cannot delete
// the tokens from Vault: it deletes the record all the same (the Cloud
// edition's does; this one stands for it), so no LOST record stays under a
// key. While the connection is lost, each pass says what it leaves out, and
// whose.
func TestAKeyOverALostConnection(t *testing.T) {
	fresh(t)
	org := testDb.DefaultData.OrganizationID
	connect(t, nil)
	asOAuth(t, org)
	fake.Delay(stripefake.OpCreateInvoice, 500*time.Millisecond)
	started := subscribe(t, newSold(t, "key"))
	id := started.ActivationInvoice.ID
	logged := recordWarnings(t)
	setLost(t, org, true)
	fake.RejectKey("ek_test_OAuth1", http.StatusBadRequest, "invalid_request_error", "parameter_invalid", "refused")

	require.Eventually(t, func() bool { return logged.leftOut(org) == 1 }, 10*time.Second, 25*time.Millisecond,
		"a pass says it leaves the lost organization's invoice out")
	require.NotEqual(t, "PUSHED", invoice(t, id).Status)

	// The key replaces the connection; the token store deletes the record,
	// then Vault refuses to delete the tokens.
	tokens.forgetWith(t, func(ctx context.Context, organizationID uuid.UUID) error {
		_, err := testServer.Dependencies.DB.Exec(ctx,
			`DELETE FROM organization_connector_oauth WHERE organization_id = $1 AND connector_name = $2`, organizationID, connector)
		if err != nil {
			return err
		}
		return errors.New("vault: connection refused")
	})
	fake.Delay(stripefake.OpCreateInvoice, 0)
	written := call(t, "PUT", "/api/connectors/"+connector+"/settings", map[string]any{"settings": map[string]any{"stripeSecretKey": "rk_test_A2"}})
	require.GreaterOrEqual(t, written.StatusCode, http.StatusInternalServerError, "the token store's failure is answered")

	stripe := capabilities(t)
	require.True(t, stripe.Connected, "the key is stored, and connects Stripe")
	require.Equal(t, provider.ConnectionKey, *stripe.ConnectionKind)
	var records int
	require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
		`SELECT count(*) FROM organization_connector_oauth WHERE organization_id = $1`, org).Scan(&records))
	require.Zero(t, records, "no LOST record stays under the key")
	pushed := waitFor(t, id, func(i invoices.Invoice) bool { return i.Status == "PUSHED" },
		"the next pass claims the invoice and pushes it with the key")
	require.Equal(t, []string{deref(pushed.Provider.ExternalInvoiceID)},
		fake.Invoices(stripefake.DefaultAccount, id.String()), "exactly one Stripe invoice")
	finalized := fake.CallsOf(stripefake.OpFinalizeInvoice)
	require.NotEmpty(t, finalized)
	require.Equal(t, "Bearer rk_test_A2", finalized[len(finalized)-1].Authorization)
}

// The record's states are whole: a lost connection says when and why, an
// active one says neither.
func TestOAuthRecordConstraints(t *testing.T) {
	fresh(t)
	org := testDb.DefaultData.OrganizationID
	connect(t, nil)
	asOAuth(t, org)

	for name, query := range map[string]string{
		"lost without a reason": `UPDATE organization_connector_oauth SET status = 'LOST', lost_at = now() WHERE organization_id = $1`,
		"active with a reason":  `UPDATE organization_connector_oauth SET lost_reason = 'REFRESH_REFUSED' WHERE organization_id = $1`,
		"an unknown reason":     `UPDATE organization_connector_oauth SET status = 'LOST', lost_at = now(), lost_reason = 'GONE' WHERE organization_id = $1`,
		"an unknown status":     `UPDATE organization_connector_oauth SET status = 'PAUSED' WHERE organization_id = $1`,
	} {
		_, err := testServer.Dependencies.DB.Exec(t.Context(), query, org)
		require.Error(t, err, name)
	}
	_, err := testServer.Dependencies.DB.Exec(t.Context(),
		`INSERT INTO connector_authorization_state (state_digest, organization_id, user_id, connector_name, livemode, expires_at)
		 VALUES ($1, $2, $3, $4, false, now() + interval '10 minutes')`, []byte("too short"), org, testDb.DefaultData.UserID, connector)
	require.Error(t, err, "a state is stored as its SHA-256")
}

// CR-003 §6: a key written over an OAUTH connection makes it KEY, and what
// the OAuth connection recorded leaves the settings.
func TestOAuthToKey(t *testing.T) {
	fresh(t)
	org := testDb.DefaultData.OrganizationID
	connect(t, nil)
	asOAuth(t, org)
	require.Equal(t, provider.ConnectionOAuth, *capabilities(t).ConnectionKind)
	forgets := tokens.watchForgets(t)

	settings := connect(t, map[string]any{"stripeSecretKey": "rk_test_A2", "connectionKind": "OAUTH"})["settings"].(map[string]any)

	require.Equal(t, "KEY", settings["connectionKind"], "a client cannot keep the connection OAUTH while writing a key")
	require.NotContains(t, settings, "stripeAccountId")
	require.NotContains(t, settings, "livemode")
	stripe := capabilities(t)
	require.True(t, stripe.Connected)
	require.Equal(t, provider.ConnectionKey, *stripe.ConnectionKind)

	// The token store is asked to forget the OAuth connection once the key
	// is stored. Forgetting is the Cloud edition's; the record this one
	// leaves shows that a KEY connection never reads it, lost or not.
	asked := forgets()
	require.Len(t, asked, 1)
	require.Equal(t, org, asked[0].organizationID)
	require.Equal(t, "KEY", asked[0].stored["connectionKind"], "after the write")
	setLost(t, org, true)
	require.True(t, capabilities(t).Connected)
}

// CR-003 §6: options written over an OAUTH connection keep it; deleting the
// settings forgets it, once they are gone.
func TestOAuthForgottenWithTheSettings(t *testing.T) {
	fresh(t)
	org := testDb.DefaultData.OrganizationID
	connect(t, nil)
	asOAuth(t, org)
	forgets := tokens.watchForgets(t)

	settings := connect(t, map[string]any{"autoFinalize": false})["settings"].(map[string]any)
	require.Equal(t, "OAUTH", settings["connectionKind"])
	require.Equal(t, oauthAccount, settings["stripeAccountId"])
	require.Empty(t, forgets(), "options written over an OAUTH connection keep it")

	require.Equal(t, fiber.StatusNoContent, call(t, "DELETE", "/api/connectors/"+connector+"/settings", nil).StatusCode)
	require.Equal(t, []forgotten{{organizationID: org, stored: nil}}, forgets())
	require.False(t, capabilities(t).Connected)
}
