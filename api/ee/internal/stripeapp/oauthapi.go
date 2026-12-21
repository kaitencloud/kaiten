package stripeapp

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
)

// grant is what Stripe answers a token exchange or a refresh: a new access
// token and a new refresh token, the old refresh token being dead from then
// on. Never logged.
type grant struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
	StripeUserID string `json:"stripe_user_id"`
	Livemode     bool   `json:"livemode"`
}

// errRefused is Stripe refusing the grant itself (a 400): an authorization
// code used or expired, a refresh token revoked, rotated away, or of an app
// since uninstalled. Retrying the same grant cannot succeed.
type errRefused struct {
	status    int
	code      string
	requestID string
}

func (e *errRefused) Error() string {
	return fmt.Sprintf("stripe refused the OAuth grant (%d %s, request %s)", e.status, e.code, e.requestID)
}

// errUnreachable is a grant whose outcome is unknown: Stripe could not be
// reached, timed out, or answered 429 or 5xx. Nothing is decided.
var errUnreachable = errors.New("stripe could not be reached for the OAuth grant")

// oauthAPI sends grants to POST /v1/oauth/token, authenticated with the
// publishing account's key of the connection's mode. stripe-go's OAuth helper
// targets Connect's host, and Core keeps stripe-go to its adapter: this is a
// plain form post.
type oauthAPI struct {
	base   string
	client *http.Client
}

// exchange trades the code Stripe's redirect carried for a first pair.
func (a oauthAPI) exchange(ctx context.Context, key, code string) (grant, error) {
	return a.grant(ctx, key, url.Values{"grant_type": {"authorization_code"}, "code": {code}})
}

// refresh exchanges a refresh token for a new pair.
func (a oauthAPI) refresh(ctx context.Context, key, refreshToken string) (grant, error) {
	return a.grant(ctx, key, url.Values{"grant_type": {"refresh_token"}, "refresh_token": {refreshToken}})
}

func (a oauthAPI) grant(ctx context.Context, key string, form url.Values) (grant, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, a.base+"/v1/oauth/token", strings.NewReader(form.Encode()))
	if err != nil {
		return grant{}, err
	}
	req.SetBasicAuth(key, "")
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	client := a.client
	if client == nil {
		client = http.DefaultClient
	}
	resp, err := client.Do(req)
	if err != nil {
		return grant{}, errUnreachable
	}
	defer func() { _ = resp.Body.Close() }()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return grant{}, errUnreachable
	}
	switch resp.StatusCode {
	case http.StatusOK:
		var out grant
		if err := json.Unmarshal(body, &out); err != nil || out.AccessToken == "" || out.RefreshToken == "" {
			// A 200 without a usable pair: the old refresh token may be dead
			// already, and nothing tells. Treated as unknown, not as refused.
			return grant{}, errUnreachable
		}
		return out, nil
	case http.StatusBadRequest:
		// The grant itself: invalid_grant and its kin.
		return grant{}, &errRefused{status: resp.StatusCode, code: errorCode(body), requestID: resp.Header.Get("Request-Id")}
	case http.StatusUnauthorized, http.StatusForbidden:
		// Our key, not the organization's token: a key rotated or mounted
		// wrong would otherwise lose every connection at once.
		return grant{}, &errKeyRefused{status: resp.StatusCode, code: errorCode(body)}
	default:
		// 429, 5xx, and anything this client does not know: no verdict.
		return grant{}, errUnreachable
	}
}

// errKeyRefused is Stripe refusing the publishing account's key: a
// configuration fault of this deployment, never a verdict on a connection.
type errKeyRefused struct {
	status int
	code   string
}

func (e *errKeyRefused) Error() string {
	return fmt.Sprintf("stripe refused the Stripe App's key (%d %s): check KAITEN_EE_STRIPE_APP_KEY_*_FILE", e.status, e.code)
}

// errorCode reads Stripe's error code, in the API's shape ({"error": {"code"}})
// or OAuth's ({"error": "invalid_grant"}). Never the message, which may echo
// a token.
func errorCode(body []byte) string {
	var apiShape struct {
		Error struct {
			Code string `json:"code"`
			Type string `json:"type"`
		} `json:"error"`
	}
	if json.Unmarshal(body, &apiShape) == nil {
		if apiShape.Error.Code != "" {
			return apiShape.Error.Code
		}
		if apiShape.Error.Type != "" {
			return apiShape.Error.Type
		}
	}
	var oauthShape struct {
		Error string `json:"error"`
	}
	if json.Unmarshal(body, &oauthShape) == nil && oauthShape.Error != "" {
		return oauthShape.Error
	}
	return "unknown"
}
