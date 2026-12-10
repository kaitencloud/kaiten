package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
)

const (
	organizationScope = "user:org:read"
	accessTokenType   = "urn:ietf:params:oauth:token-type:access_token"
	exchangeGrant     = "urn:ietf:params:oauth:grant-type:token-exchange"
	maxTokenBytes     = 16 << 10
	maxClerkResponse  = 64 << 10
)

var (
	errInvalidToken = errors.New("invalid OAuth access token")
	errExchange     = errors.New("OAuth exchange unavailable")
)

type clerk struct {
	cfg    config
	http   *http.Client
	source *oidc.IDTokenVerifier
	target *oidc.IDTokenVerifier
}

type accessClaims struct {
	ClientID    string          `json:"client_id"`
	Org         string          `json:"org_id"`
	ExternalOrg json.RawMessage `json:"kaiten_external_org_id"`
	GrantedOrgs json.RawMessage `json:"granted_orgs"`
	TokenID     json.RawMessage `json:"kaiten_token_id"`
	Scope       string          `json:"scope"`
	Scopes      []string        `json:"scp"`
	Act         *struct {
		Subject string `json:"sub"`
		Issuer  string `json:"iss"`
	} `json:"act"`
}

func newClerk(cfg config, client *http.Client) *clerk {
	// The OIDC library handles remote keys, signature/algorithm, issuer, audience
	// and time validation. Extra access-token constraints are enforced below.
	keys := oidc.NewRemoteKeySet(oidc.ClientContext(context.Background(), client), cfg.issuer+"/.well-known/jwks.json")
	verifier := func(audience string) *oidc.IDTokenVerifier {
		return oidc.NewVerifier(cfg.issuer, keys, &oidc.Config{ClientID: audience, SupportedSigningAlgs: []string{oidc.RS256}})
	}
	return &clerk{cfg: cfg, http: client, source: verifier(cfg.resource), target: verifier(cfg.apiAudience())}
}

func isAccessJWT(token string) bool {
	if len(token) > maxTokenBytes || strings.Count(token, ".") != 2 {
		return false
	}
	encoded, _, _ := strings.Cut(token, ".")
	header, err := base64.RawURLEncoding.DecodeString(encoded)
	if err != nil {
		return false
	}
	var fields struct {
		Type string `json:"typ"`
	}
	return json.Unmarshal(header, &fields) == nil &&
		(strings.EqualFold(fields.Type, "at+jwt") || strings.EqualFold(fields.Type, "application/at+jwt"))
}

func (c *clerk) verify(ctx context.Context, verifier *oidc.IDTokenVerifier, raw, audience string) (*oidc.IDToken, accessClaims, error) {
	var claims accessClaims
	// The untrusted header is only an early type rejection. The library later
	// verifies the signed header and payload before we use any claim.
	if !isAccessJWT(raw) {
		return nil, claims, errInvalidToken
	}
	verified, err := verifier.Verify(ctx, raw)
	if err != nil || len(verified.Audience) != 1 || verified.Audience[0] != audience || verified.Subject == "" || !verified.Expiry.After(time.Now()) {
		return nil, claims, errInvalidToken
	}
	if verified.Claims(&claims) != nil || claims.Org != c.cfg.organization ||
		len(claims.GrantedOrgs) != 0 || len(claims.TokenID) != 0 {
		return nil, claims, errInvalidToken
	}
	if len(claims.ExternalOrg) != 0 {
		var external string
		if json.Unmarshal(claims.ExternalOrg, &external) != nil || external != claims.Org {
			return nil, claims, errInvalidToken
		}
	}
	return verified, claims, nil
}

func (c *clerk) delegate(ctx context.Context, raw string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	source, claims, err := c.verify(ctx, c.source, raw, c.cfg.resource)
	if err != nil || !c.cfg.clients[claims.ClientID] || claims.Act != nil || !hasOrgScope(claims) {
		return "", errInvalidToken
	}
	form := url.Values{
		"grant_type": {exchangeGrant}, "subject_token": {raw}, "subject_token_type": {accessTokenType},
		"resource": {c.cfg.apiAudience()}, "organization_id": {c.cfg.organization},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.cfg.issuer+"/oauth/token", strings.NewReader(form.Encode()))
	if err != nil {
		return "", errExchange
	}
	req.SetBasicAuth(c.cfg.exchangeClientID, c.cfg.exchangeSecret)
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "application/json")
	res, err := c.http.Do(req)
	if err != nil {
		return "", errExchange
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return "", errExchange
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, maxClerkResponse+1))
	var reply struct {
		Token string `json:"access_token"`
		Type  string `json:"token_type"`
	}
	if err != nil || len(body) > maxClerkResponse || json.Unmarshal(body, &reply) != nil || !strings.EqualFold(reply.Type, "Bearer") || reply.Token == raw {
		return "", errExchange
	}
	target, delegated, err := c.verify(ctx, c.target, reply.Token, c.cfg.apiAudience())
	if err != nil || delegated.Act == nil || delegated.Act.Subject != c.cfg.exchangeClientID ||
		(delegated.Act.Issuer != "" && delegated.Act.Issuer != c.cfg.issuer) ||
		target.Subject != source.Subject || target.Expiry.After(source.Expiry) || target.Expiry.After(time.Now().Add(5*time.Minute)) {
		return "", errExchange
	}
	return reply.Token, nil
}

func hasOrgScope(claims accessClaims) bool {
	for _, scope := range append(strings.Fields(claims.Scope), claims.Scopes...) {
		if scope == organizationScope {
			return true
		}
	}
	return false
}
