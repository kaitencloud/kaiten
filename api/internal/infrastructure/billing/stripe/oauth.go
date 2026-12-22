package stripe

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/provider"
)

// OAuthTokens is where the access token of an OAUTH connection comes from.
// Core holds no implementation: the Cloud edition supplies one through
// Options.OAuth (CR-003 §9). Without it, an OAUTH connection is not
// connected.
//
// Both methods answer provider errors: NOT_CONNECTED (connection_lost) for a
// connection that is LOST, UNAVAILABLE when a token cannot be had right now.
// An implementation reads the token shared by every replica on every call,
// so the adapter never keeps one beyond the call it made it for.
type OAuthTokens interface {
	// AccessToken answers a usable access token for the organization's
	// connection, refreshed first when it is about to expire.
	AccessToken(ctx context.Context, organizationID uuid.UUID) (string, error)
	// Renew answers another access token after Stripe refused rejected with
	// a 401. When rejected was already replaced, the replacement is answered
	// without a refresh.
	Renew(ctx context.Context, organizationID uuid.UUID, rejected string) (string, error)
	// Modes are the modes this deployment offers the connection in: the
	// ones its OAuth client is configured for.
	Modes() provider.OAuthModes
	// Forget deletes the organization's tokens and its connection's record,
	// once the connector's settings no longer describe an OAUTH connection
	// (CR-003 §6). It cannot revoke the tokens: the authorization stays
	// granted in the Stripe account. Nothing to forget is no error. The
	// record goes even when the tokens cannot be deleted, which is then
	// answered: a LOST record left under a key would keep the
	// organization's invoices out of the push batch, and the tokens are
	// forgotten again at the next settings write or deletion.
	Forget(ctx context.Context, organizationID uuid.UUID) error
}

// ForgetOAuth implements provider.OAuthForgetter. Without a token source
// there is no OAuth connection to forget.
func (a *Adapter) ForgetOAuth(ctx context.Context, organizationID uuid.UUID) error {
	if a.opts.OAuth == nil {
		return nil
	}
	return a.opts.OAuth.Forget(ctx, organizationID)
}

// defaultHTTPTimeout is stripe-go's own default, kept for the client the
// adapter builds when it wraps the transport.
const defaultHTTPTimeout = 80 * time.Second

func errOAuthNotOffered() error {
	return &provider.Error{
		Class: provider.ClassNotConnected, Code: "oauth_not_offered", Param: "", RequestID: "",
		Message: "the Stripe connection is OAUTH and this deployment does not offer it",
	}
}

// bearer is the credential of one call, and the HTTP client to make it with.
// A KEY connection sends its key. An OAUTH one sends the access token the
// settings carry (the exchange's checks), or the current shared one, with a
// client that renews it once on a 401 (CR-003 §5 rule 5).
func (a *Adapter) bearer(ctx context.Context, organizationID uuid.UUID, s *Settings) (string, *http.Client, error) {
	if s.Kind != ConnectionOAuth {
		return s.SecretKey, a.opts.HTTPClient, nil
	}
	if s.AccessToken != "" {
		return s.AccessToken, a.opts.HTTPClient, nil
	}
	if a.opts.OAuth == nil {
		return "", nil, errOAuthNotOffered()
	}
	token, err := a.opts.OAuth.AccessToken(ctx, organizationID)
	if err != nil {
		return "", nil, asProviderError(err)
	}
	base := a.opts.HTTPClient
	if base == nil {
		base = &http.Client{Timeout: defaultHTTPTimeout}
	}
	transport := base.Transport
	if transport == nil {
		transport = http.DefaultTransport
	}
	client := *base
	client.Transport = &renewing{base: transport, renew: func(rejected string) (string, error) {
		return a.opts.OAuth.Renew(ctx, organizationID, rejected)
	}}
	return token, &client, nil
}

// asProviderError keeps a provider error as the token source answered it,
// and makes anything else UNAVAILABLE: a token that cannot be had is no
// verdict on the connection.
func asProviderError(err error) error {
	var providerErr *provider.Error
	if errors.As(err, &providerErr) {
		return providerErr
	}
	return &provider.Error{
		Class: provider.ClassUnavailable, Code: "token_unavailable", Param: "", RequestID: "",
		Message: "the Stripe access token could not be obtained",
	}
}

// renewing replays a request once, with a renewed access token, when Stripe
// answers 401. A 401 means Stripe processed nothing, and the replay keeps the
// request's idempotency key, so it is not a retry in the sense billing owns:
// MaxNetworkRetries stays 0. A second 401 is answered as it is. The token it
// renewed to is sent on the client's later requests, so a call that makes
// several requests renews once.
type renewing struct {
	base  http.RoundTripper
	renew func(rejected string) (string, error)

	mu      sync.Mutex
	renewed string
}

func (t *renewing) RoundTrip(req *http.Request) (*http.Response, error) {
	t.mu.Lock()
	renewed := t.renewed
	t.mu.Unlock()
	if renewed != "" {
		var err error
		if req, err = withBearer(req, renewed); err != nil {
			return nil, err
		}
	}
	resp, err := t.base.RoundTrip(req)
	if err != nil || resp.StatusCode != http.StatusUnauthorized || (req.Body != nil && req.GetBody == nil) {
		return resp, err
	}
	rejected := strings.TrimPrefix(req.Header.Get("Authorization"), "Bearer ")
	token, err := t.renew(rejected)
	if err != nil {
		drain(resp)
		return nil, asProviderError(err)
	}
	retry, err := withBearer(req, token)
	if err != nil {
		drain(resp)
		return nil, err
	}
	drain(resp)
	t.mu.Lock()
	t.renewed = token
	t.mu.Unlock()
	return t.base.RoundTrip(retry)
}

// withBearer is req with another bearer and a fresh copy of its body.
func withBearer(req *http.Request, token string) (*http.Request, error) {
	out := req.Clone(req.Context())
	out.Header.Set("Authorization", "Bearer "+token)
	if req.GetBody != nil {
		body, err := req.GetBody()
		if err != nil {
			return nil, err
		}
		out.Body = body
	}
	return out, nil
}

func drain(resp *http.Response) {
	_, _ = io.Copy(io.Discard, resp.Body)
	_ = resp.Body.Close()
}
