package main

import (
	"crypto/rand"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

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

func testConfig() config {
	return config{resource: site + "/mcp", issuer: issuer, worker: "http://mcp-worker:8000/mcp", organization: "org_pilot",
		exchangeClientID: "broker", exchangeSecret: "fixture-secret", clients: map[string]bool{"codealta": true}}
}

type fixture struct {
	handler          http.Handler
	key              *rsa.PrivateKey
	exchanges, calls atomic.Int64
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
		case cfg.worker:
			f.calls.Add(1)
			if req.Host != "npd.example.test" || req.Header.Get("Cookie") != "" || req.Header.Get("X-Auth-Request-User") != "" || req.Header.Get("X-Forwarded-For") != "" {
				return nil, fmt.Errorf("unexpected worker headers")
			}
			result := jwt.MapClaims{}
			_, err := jwt.ParseWithClaims(strings.TrimPrefix(req.Header.Get("Authorization"), "Bearer "), result,
				func(*jwt.Token) (any, error) { return &key.PublicKey, nil }, jwt.WithAudience(cfg.apiAudience()), jwt.WithValidMethods([]string{"RS256"}))
			if err != nil {
				return nil, fmt.Errorf("worker did not receive an API token")
			}
			if behavior == "worker-denied" {
				return response(401, ""), nil
			}
			r := response(200, fmt.Sprintf("event: message\ndata: {\"actor\":%q}\n\n", result["sub"]))
			r.Header.Set("Content-Type", "text/event-stream")
			r.Header.Set("Set-Cookie", "private=value")
			return r, nil
		default:
			return nil, fmt.Errorf("unexpected upstream")
		}
	})
	client := &http.Client{Transport: transport, Timeout: 3 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	f.handler = newGateway(cfg, newClerk(cfg, client), transport)
	return f
}

func (f *fixture) request(method, path, bearer string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, site+path, strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"tools/list"}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("MCP-Protocol-Version", "2025-11-25")
	req.Header.Set("Cookie", "session=ignored")
	req.Header.Set("X-Auth-Request-User", "ignored")
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	resp := httptest.NewRecorder()
	f.handler.ServeHTTP(resp, req)
	return resp
}

func TestDiscoveryAndTokenRejections(t *testing.T) {
	f := newFixture(t, "")
	discovery := f.request("GET", metadataPath, "")
	require.Equal(t, 200, discovery.Code)
	require.Equal(t, "application/json", discovery.Header().Get("Content-Type"))
	var document map[string]any
	require.NoError(t, json.Unmarshal(discovery.Body.Bytes(), &document))
	require.Equal(t, site+"/mcp", document["resource"])
	require.Equal(t, []any{issuer}, document["authorization_servers"])
	for _, path := range []string{metadataPath + "/", "/%6dcp", "/mcp?alias=1"} {
		require.Equal(t, 404, f.request("GET", path, "").Code)
	}
	for _, change := range []jwt.MapClaims{
		{"aud": site + "/api"}, {"aud": []string{site + "/mcp", site + "/api"}}, {"exp": 1},
		{"iss": "https://wrong.example.test"}, {"client_id": "unlisted"}, {"org_id": "org_other"},
		{"scope": "profile"}, {"kaiten_external_org_id": nil}, {"granted_orgs": []any{"org_pilot", "org_other"}},
	} {
		token, err := signature(f.key, "at+jwt", change)
		require.NoError(t, err)
		require.Equal(t, 401, f.request("POST", "/mcp", token).Code)
	}
	session, err := signature(f.key, "JWT", nil)
	require.NoError(t, err)
	for _, token := range []string{"", "opaque-fixture", session} {
		r := f.request("POST", "/mcp", token)
		require.Equal(t, 401, r.Code)
		require.Contains(t, r.Header().Get("WWW-Authenticate"), site+metadataPath)
	}
	require.Zero(t, f.exchanges.Load())
	require.Zero(t, f.calls.Load())
}

func TestConcurrentDelegationAndStreaming(t *testing.T) {
	f := newFixture(t, "")
	for _, user := range []string{"viewer_one", "viewer_two"} {
		t.Run(user, func(t *testing.T) {
			t.Parallel()
			token, err := signature(f.key, "at+jwt", jwt.MapClaims{"sub": user})
			require.NoError(t, err)
			for range 2 {
				r := f.request("POST", "/mcp", token)
				require.Equal(t, 200, r.Code)
				require.Equal(t, "text/event-stream", r.Header().Get("Content-Type"))
				require.Empty(t, r.Header().Get("Set-Cookie"))
				require.Contains(t, r.Body.String(), fmt.Sprintf("\"actor\":%q", user))
			}
		})
	}
	t.Cleanup(func() { require.Equal(t, int64(4), f.exchanges.Load()); require.Equal(t, int64(4), f.calls.Load()) })
}

func TestExchangeFailsClosed(t *testing.T) {
	for _, behavior := range []string{"wrong-subject", "wrong-actor", "wrong-org", "long-lived", "replay", "outage", "worker-denied"} {
		t.Run(behavior, func(t *testing.T) {
			f := newFixture(t, behavior)
			token, err := signature(f.key, "at+jwt", nil)
			require.NoError(t, err)
			r := f.request("POST", "/mcp", token)
			require.Equal(t, 503, r.Code)
			require.Empty(t, r.Header().Get("WWW-Authenticate"))
			if behavior != "worker-denied" {
				require.Zero(t, f.calls.Load())
			}
		})
	}
}
