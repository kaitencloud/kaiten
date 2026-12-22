package stripe_test

import (
	"context"
	"errors"
	"net/http"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/provider"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/stripe"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/stripe/stripefake"
)

// tokens is an OAuth token source with one organization's token.
type tokens struct {
	mu         sync.Mutex
	current    string
	next       string // what Renew answers
	accessErr  error
	renewErr   error
	asked      []uuid.UUID
	rejections []string
	forgotten  []uuid.UUID
	forgetErr  error
	modes      provider.OAuthModes
}

func (s *tokens) Modes() provider.OAuthModes { return s.modes }

func (s *tokens) AccessToken(_ context.Context, organizationID uuid.UUID) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.asked = append(s.asked, organizationID)
	return s.current, s.accessErr
}

func (s *tokens) Renew(_ context.Context, _ uuid.UUID, rejected string) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.rejections = append(s.rejections, rejected)
	if s.renewErr != nil {
		return "", s.renewErr
	}
	s.current = s.next
	return s.current, nil
}

func (s *tokens) Forget(_ context.Context, organizationID uuid.UUID) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.forgotten = append(s.forgotten, organizationID)
	return s.forgetErr
}

var lost = &provider.Error{Class: provider.ClassNotConnected, Code: "connection_lost", Message: "the Stripe connection is lost"}

func oauthFixture(t *testing.T, source stripe.OAuthTokens) fixture {
	t.Helper()
	fake := stripefake.New(t)
	options := stripe.Options{BaseURL: fake.URL(), HTTPClient: fake.Client()}
	if source != nil {
		options.OAuth = source
	}
	settings := stripe.Settings{Kind: stripe.ConnectionOAuth, AccountID: "acct_1", TaxBehavior: stripe.TaxExclusive, AutoFinalize: true}
	return fixture{
		fake: fake, adapter: stripe.New(options),
		ref: provider.Ref{OrganizationID: uuid.New(), Settings: &settings}, ctx: context.Background(),
	}
}

func TestOAuthConnectionSendsTheCurrentAccessToken(t *testing.T) {
	source := &tokens{current: "ek_test_T1"}
	f := oauthFixture(t, source)

	_, id := f.customer(t)

	require.NotEmpty(t, id)
	create := f.fake.CallsOf(stripefake.OpCreateCustomer)
	require.Len(t, create, 1)
	require.Equal(t, "Bearer ek_test_T1", create[0].Authorization)
	require.Contains(t, source.asked, f.ref.OrganizationID, "the token is the organization's")
	require.Empty(t, source.rejections)
}

// The customer's link opens the connection's account, named in the settings.
func TestOAuthCustomerLinkOpensTheAccount(t *testing.T) {
	f := oauthFixture(t, &tokens{current: "ek_test_T1"})

	c, id := f.customer(t)
	record, err := f.adapter.EnsureCustomer(f.ctx, f.ref, c)

	require.NoError(t, err)
	require.Equal(t, "https://dashboard.stripe.com/b/acct_1?destination=%2Ftest%2Fcustomers%2F"+id, record.WebURL)
}

func TestOAuthConnectionWithoutATokenSource(t *testing.T) {
	f := oauthFixture(t, nil)

	_, err := f.adapter.EnsureCustomer(f.ctx, f.ref, provider.Customer{CustomerID: uuid.New(), Email: "ap@acme.test"})

	require.Equal(t, provider.ClassNotConnected, provider.ClassOf(err))
	var providerErr *provider.Error
	require.ErrorAs(t, err, &providerErr)
	require.Equal(t, "oauth_not_offered", providerErr.Code)
	require.Zero(t, f.fake.Count(stripefake.OpCreateCustomer)+f.fake.Count(stripefake.OpSearchCustomers), "Stripe is never called")
}

func TestOAuthTokenSourceRefusals(t *testing.T) {
	t.Run("a lost connection is answered as it is, with no call", func(t *testing.T) {
		f := oauthFixture(t, &tokens{accessErr: lost})
		_, err := f.adapter.CheckCredentials(f.ctx, f.ref)
		require.ErrorIs(t, err, lost)
		require.Zero(t, f.fake.Count(stripefake.OpListCustomers))
	})

	t.Run("any other failure is UNAVAILABLE", func(t *testing.T) {
		f := oauthFixture(t, &tokens{accessErr: errors.New("vault: connection refused")})
		_, err := f.adapter.CheckCredentials(f.ctx, f.ref)
		require.Equal(t, provider.ClassUnavailable, provider.ClassOf(err))
		require.NotContains(t, err.Error(), "vault")
	})
}

func TestOAuthRenewsOnceOn401(t *testing.T) {
	t.Run("the request is made again with the renewed token", func(t *testing.T) {
		source := &tokens{current: "ek_test_Old1", next: "ek_test_New1"}
		f := oauthFixture(t, source)
		f.fake.RejectKey("ek_test_Old1", http.StatusUnauthorized, "invalid_request_error", "api_key_expired", "Expired API Key provided: ek_test_****Old1")

		_, err := f.adapter.CheckCredentials(f.ctx, f.ref)

		require.NoError(t, err)
		require.Equal(t, []string{"ek_test_Old1"}, source.rejections)
		list := f.fake.CallsOf(stripefake.OpListCustomers)
		require.Len(t, list, 2)
		require.Equal(t, "Bearer ek_test_Old1", list[0].Authorization)
		require.Equal(t, "Bearer ek_test_New1", list[1].Authorization)
		require.Equal(t, list[0].Form, list[1].Form)
	})

	t.Run("a call of several requests renews once", func(t *testing.T) {
		source := &tokens{current: "ek_test_Old2", next: "ek_test_New2"}
		f := oauthFixture(t, source)
		c, _ := f.customer(t)
		f.fake.RejectKey("ek_test_Old2", http.StatusUnauthorized, "invalid_request_error", "api_key_expired", "expired")

		c.Email = "billing@acme.test"
		_, err := f.adapter.EnsureCustomer(f.ctx, f.ref, c)

		require.NoError(t, err)
		require.Len(t, source.rejections, 1)
		update := f.fake.CallsOf(stripefake.OpUpdateCustomer)
		require.Len(t, update, 1)
		require.Equal(t, "Bearer ek_test_New2", update[0].Authorization, "the later request starts with the renewed token")
	})

	t.Run("a second 401 stands", func(t *testing.T) {
		source := &tokens{current: "ek_test_Old3", next: "ek_test_New3"}
		f := oauthFixture(t, source)
		f.fake.RejectKey("ek_test_Old3", http.StatusUnauthorized, "invalid_request_error", "api_key_expired", "expired")
		f.fake.RejectKey("ek_test_New3", http.StatusUnauthorized, "invalid_request_error", "api_key_expired", "Expired API Key provided: ek_test_New3")

		_, err := f.adapter.CheckCredentials(f.ctx, f.ref)

		var providerErr *provider.Error
		require.ErrorAs(t, err, &providerErr)
		require.Equal(t, provider.ClassNotConnected, providerErr.Class)
		require.Equal(t, "credentials_rejected", providerErr.Code)
		require.Len(t, source.rejections, 1, "renewed once")
		require.NotContains(t, err.Error(), "ek_test_New3", "an echoed token is scrubbed")
	})

	t.Run("a renewal the token source refuses is its answer", func(t *testing.T) {
		source := &tokens{current: "ek_test_Old4", renewErr: lost}
		f := oauthFixture(t, source)
		f.fake.RejectKey("ek_test_Old4", http.StatusUnauthorized, "invalid_request_error", "api_key_expired", "expired")

		_, err := f.adapter.CheckCredentials(f.ctx, f.ref)

		require.ErrorIs(t, err, lost)
		require.Equal(t, 1, f.fake.Count(stripefake.OpListCustomers))
	})
}

// The exchange checks a token it has not stored yet: given in the settings,
// it is used as it is, with no token source.
func TestOAuthAccessTokenGivenInTheSettings(t *testing.T) {
	f := oauthFixture(t, nil)
	ref := f.with(stripe.Settings{Kind: stripe.ConnectionOAuth, AccountID: "acct_1", Live: true, AccessToken: "ek_live_Fresh1"})

	account, err := f.adapter.CheckCredentials(f.ctx, ref)

	require.NoError(t, err)
	require.True(t, account.Livemode)
	require.Equal(t, "Bearer ek_live_Fresh1", f.fake.CallsOf(stripefake.OpListCustomers)[0].Authorization)

	f.fake.RejectKey("ek_live_Bad1", http.StatusUnauthorized, "invalid_request_error", "api_key_expired", "Expired API Key provided: ek_live_Bad1")
	_, err = f.adapter.CheckCredentials(f.ctx, f.with(stripe.Settings{Kind: stripe.ConnectionOAuth, AccountID: "acct_1", AccessToken: "ek_live_Bad1"}))
	require.Equal(t, provider.ClassNotConnected, provider.ClassOf(err))
	require.NotContains(t, err.Error(), "ek_live_Bad1")
}

func TestOAuthIsOfferedInTheTokenSourcesModes(t *testing.T) {
	require.Equal(t, provider.OAuthModes{}, stripe.New(stripe.Options{}).Capabilities().OAuth, "Community offers none")
	offered := stripe.New(stripe.Options{OAuth: &tokens{modes: provider.OAuthModes{Test: true}}})
	require.Equal(t, provider.OAuthModes{Test: true}, offered.Capabilities().OAuth)
}

// The adapter forgets an organization's OAuth connection through its token
// source; with none, as in Core, there is nothing to forget.
func TestForgetOAuth(t *testing.T) {
	source := &tokens{forgetErr: errors.New("vault: connection refused")}
	f := oauthFixture(t, source)

	require.ErrorIs(t, f.adapter.ForgetOAuth(f.ctx, f.ref.OrganizationID), source.forgetErr)
	require.Equal(t, []uuid.UUID{f.ref.OrganizationID}, source.forgotten)

	require.NoError(t, oauthFixture(t, nil).adapter.ForgetOAuth(f.ctx, f.ref.OrganizationID))
}

func TestParseTellsTheConnectionKind(t *testing.T) {
	legacy, err := stripe.Parse(map[string]any{"stripeSecretKey": "rk_test_A1"})
	require.NoError(t, err)
	require.Equal(t, provider.ConnectionKey, legacy.ConnectionKind)
	oauth, err := stripe.Parse(map[string]any{"connectionKind": "OAUTH", "livemode": true, "stripeAccountId": "acct_1"})
	require.NoError(t, err)
	require.Equal(t, provider.ConnectionOAuth, oauth.ConnectionKind)
}
