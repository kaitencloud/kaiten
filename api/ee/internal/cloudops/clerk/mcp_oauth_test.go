package clerk

import (
	"crypto/rand"
	"crypto/rsa"
	"encoding/base64"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/golang-jwt/jwt/v5"
	"github.com/stretchr/testify/require"
)

const (
	site   = "https://npd.example.test"
	issuer = "https://clerk.example.test"
)

type roundTrip func(*http.Request) (*http.Response, error)

func (fn roundTrip) RoundTrip(req *http.Request) (*http.Response, error) { return fn(req) }

func response(status int, body string) *http.Response {
	return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body)), Header: make(http.Header)}
}

func testConfig() mcpOAuthConfig {
	return mcpOAuthConfig{resource: site + "/mcp", issuer: issuer, organization: "org_pilot",
		exchangeClientID: "broker", exchangeSecret: "fixture-secret", clients: map[string]bool{"codealta": true}}
}

type fixture struct {
	app       *fiber.App
	key       *rsa.PrivateKey
	exchanges atomic.Int64
}

func signature(key *rsa.PrivateKey, typ string, extra jwt.MapClaims) (string, error) {
	claims := jwt.MapClaims{
		"iss": issuer, "sub": "user_viewer", "aud": []string{site + "/mcp"}, "org_id": "org_pilot",
		"client_id": "codealta", "scope": "user:org:read", "exp": time.Now().Add(4 * time.Minute).Unix(),
	}
	for name, value := range extra {
		claims[name] = value
	}
	token := jwt.NewWithClaims(jwt.SigningMethodRS256, claims)
	token.Header["typ"], token.Header["kid"] = typ, "test"
	return token.SignedString(key)
}

func newFixture(t *testing.T, behavior string) *fixture {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	require.NoError(t, err)
	f := &fixture{key: key}
	cfg := testConfig()
	transport := roundTrip(func(req *http.Request) (*http.Response, error) {
		switch req.URL.String() {
		case issuer + "/.well-known/jwks.json":
			return response(200, fmt.Sprintf("{\"keys\":[{\"kty\":\"RSA\",\"kid\":\"test\",\"alg\":\"RS256\",\"n\":%q,\"e\":\"AQAB\"}]}",
				base64.RawURLEncoding.EncodeToString(key.PublicKey.N.Bytes()))), nil
		case issuer + "/oauth/token":
			f.exchanges.Add(1)
			id, secret, ok := req.BasicAuth()
			if !ok || id != cfg.exchangeClientID || secret != cfg.exchangeSecret || req.ParseForm() != nil ||
				req.Form.Get("grant_type") != exchangeGrant || req.Form.Get("subject_token_type") != accessTokenType ||
				req.Form.Get("resource") != cfg.apiAudience() || req.Form.Get("organization_id") != cfg.organization {
				return nil, fmt.Errorf("invalid exchange request")
			}
			if behavior == "outage" {
				return response(302, ""), nil
			}
			source := req.Form.Get("subject_token")
			incoming := jwt.MapClaims{}
			_, err := jwt.ParseWithClaims(source, incoming, func(*jwt.Token) (any, error) { return &key.PublicKey, nil }, jwt.WithValidMethods([]string{"RS256"}))
			if err != nil {
				return nil, fmt.Errorf("invalid signed fixture")
			}
			claims := jwt.MapClaims{"aud": cfg.apiAudience(), "sub": incoming["sub"], "act": map[string]string{"sub": "broker"}, "exp": time.Now().Add(time.Minute).Unix()}
			switch behavior {
			case "wrong-subject":
				claims["sub"] = "somebody_else"
			case "wrong-actor":
				claims["act"] = map[string]string{"sub": "other"}
			case "wrong-org":
				claims["org_id"] = "org_other"
			case "long-lived":
				claims["exp"] = time.Now().Add(5 * time.Minute).Unix()
			}
			target, err := signature(key, "at+jwt", claims)
			if err != nil {
				return nil, err
			}
			if behavior == "replay" {
				target = source
			}
			return response(200, fmt.Sprintf("{\"access_token\":%q,\"token_type\":\"Bearer\"}", target)), nil
		default:
			return nil, fmt.Errorf("unexpected upstream")
		}
	})
	client := &http.Client{Transport: transport, Timeout: 3 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	f.app = fiber.New()
	f.app.Add([]string{"GET", "POST", "DELETE"}, MCPOAuthCheckPath, newMCPOAuth(cfg, client).check)
	return f
}

func (f *fixture) request(t *testing.T, method, path string, bearer ...string) *http.Response {
	t.Helper()
	req := httptest.NewRequest(method, path, nil)
	for _, value := range bearer {
		req.Header.Add("Authorization", "Bearer "+value)
	}
	res, err := f.app.Test(req)
	require.NoError(t, err)
	t.Cleanup(func() { _ = res.Body.Close() })
	return res
}

func TestMCPAuthorizationCheck(t *testing.T) {
	f := newFixture(t, "")
	for _, claims := range []jwt.MapClaims{
		{"aud": site + "/api"}, {"aud": []string{site + "/mcp", site + "/api"}}, {"exp": 1},
		{"iss": "https://other.example.test"}, {"org_id": "org_other"}, {"client_id": "other"},
		{"scope": "profile"}, {"kaiten_external_org_id": nil}, {"granted_orgs": []string{"org_pilot", "org_other"}},
	} {
		token, err := signature(f.key, "at+jwt", claims)
		require.NoError(t, err)
		r := f.request(t, "POST", MCPOAuthCheckPath, token)
		require.Equal(t, 401, r.StatusCode)
		require.Contains(t, r.Header.Get("WWW-Authenticate"), site+"/.well-known/oauth-protected-resource/mcp")
		require.Empty(t, r.Header.Get("Authorization"))
	}
	session, err := signature(f.key, "JWT", nil)
	require.NoError(t, err)
	for _, bearer := range [][]string{nil, {"opaque-fixture"}, {session}, {session, session}} {
		require.Equal(t, 401, f.request(t, "GET", MCPOAuthCheckPath, bearer...).StatusCode)
	}
	require.Equal(t, 404, f.request(t, "GET", MCPOAuthCheckPath+"?alias=1").StatusCode)
	require.Zero(t, f.exchanges.Load())
}

func TestMCPConcurrentTokenHandoff(t *testing.T) {
	f := newFixture(t, "")
	for _, user := range []string{"viewer_one", "viewer_two"} {
		t.Run(user, func(t *testing.T) {
			t.Parallel()
			raw, err := signature(f.key, "at+jwt", jwt.MapClaims{"sub": user})
			require.NoError(t, err)
			for _, method := range []string{"GET", "POST", "DELETE"} {
				r := f.request(t, method, MCPOAuthCheckPath, raw)
				require.Equal(t, 200, r.StatusCode)
				delegated := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
				require.NotEqual(t, raw, delegated)
				parsed := jwt.MapClaims{}
				_, err := jwt.ParseWithClaims(delegated, parsed, func(*jwt.Token) (any, error) { return &f.key.PublicKey, nil }, jwt.WithAudience(site+"/api"), jwt.WithValidMethods([]string{"RS256"}))
				require.NoError(t, err)
				require.Equal(t, user, parsed["sub"])
				require.Equal(t, "org_pilot", parsed["org_id"])
			}
		})
	}
	t.Cleanup(func() { require.Equal(t, int64(6), f.exchanges.Load()) })
}

func TestMCPExchangeFailsClosed(t *testing.T) {
	for _, failure := range []string{"wrong-subject", "wrong-actor", "wrong-org", "long-lived", "replay", "outage"} {
		t.Run(failure, func(t *testing.T) {
			f := newFixture(t, failure)
			raw, err := signature(f.key, "at+jwt", nil)
			require.NoError(t, err)
			r := f.request(t, "POST", MCPOAuthCheckPath, raw)
			require.Equal(t, 503, r.StatusCode)
			require.Empty(t, r.Header.Get("Authorization"))
		})
	}
}
