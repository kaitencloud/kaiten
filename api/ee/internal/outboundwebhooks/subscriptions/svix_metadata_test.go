package subscriptions

import (
	"context"
	"crypto/tls"
	"errors"
	"io"
	"net/http"
	"net/http/httptrace"
	"strings"
	"testing"

	"github.com/google/uuid"
)

const (
	svixFixtureOrigin = "https://svix.example.invalid"
	svixFixtureToken  = "synthetic_environment_read_token"
	svixFixtureKey    = "whsec_synthetic_key"
	svixFixtureRow    = `{"id":"ep_abc","uid":"legacy:uid","url":"https://hooks.example.invalid/receive","filterTypes":["com.example.created"],"createdAt":"2026-01-01T00:00:00Z","updatedAt":"2026-01-01T00:00:00Z","version":1}`
)

type svixFixtureTransport func(*http.Request) (*http.Response, error)

func (f svixFixtureTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func svixFixtureConfig() SvixMetadataConfig {
	org := uuid.MustParse("2b98eab0-40a0-4f6a-8409-df258dd162ec")
	return SvixMetadataConfig{
		Origin: svixFixtureOrigin, Environment: "test-eu", EnvironmentToken: svixFixtureToken,
		Scope: MetadataScope{Organization: org, Generation: uuid.New(), ProviderApp: org.String()},
	}
}

func svixWithFixture(t *testing.T, cfg SvixMetadataConfig, fn svixFixtureTransport) MetadataSource {
	t.Helper()
	source, err := NewSvixMetadataSource(cfg)
	if err != nil {
		t.Fatal(err)
	}
	before := source.(*svixMetadataSource)
	if transport := before.client.Transport.(*http.Transport); transport.Proxy != nil || !transport.DisableCompression || transport.TLSClientConfig == nil || transport.TLSClientConfig.MinVersion != tls.VersionTLS12 || transport.TLSClientConfig.InsecureSkipVerify || before.client.Jar != nil {
		t.Fatal("expected private direct transport with default TLS verification, no cookies or transparent decompression")
	}
	before.client.Transport = fn
	return source
}

func svixFixtureResponse(status int, body string) *http.Response {
	return &http.Response{StatusCode: status, ContentLength: -1,
		Header: http.Header{"Content-Type": {"application/json"}}, Body: io.NopCloser(strings.NewReader(body))}
}

func TestSvixMetadataBindsReadPathsAndUsesCanonicalSigningKeyPath(t *testing.T) {
	cfg := svixFixtureConfig()
	base := "/api/v1/app/" + cfg.Scope.ProviderApp + "/endpoint"
	request := 0
	paths := []string{base + "?limit=100", base + "/legacy:uid", base + "/ep_abc/secret"}
	bodies := []string{`{"data":[` + svixFixtureRow + `],"done":true,"iterator":null}`, svixFixtureRow, `{"key":"` + svixFixtureKey + `"}`}
	type callerTokenKey struct{}
	source := svixWithFixture(t, cfg, func(r *http.Request) (*http.Response, error) {
		if request >= len(paths) || r.Method != "GET" || r.URL.Scheme+"://"+r.URL.Host != cfg.Origin || r.URL.RequestURI() != paths[request] || r.Body != nil {
			t.Fatalf("unexpected request index %d: %s %s", request, r.Method, r.URL.RequestURI())
		}
		if len(r.Header) != 3 || r.Header.Get("Authorization") != "Bearer "+svixFixtureToken || r.Header.Get("Accept") != "application/json" || r.Header.Get("Cache-Control") != "no-store" ||
			r.Context().Value(callerTokenKey{}) != nil || httptrace.ContextClientTrace(r.Context()) != nil {
			t.Fatal("unexpected carrier on provider request")
		}
		if _, bounded := r.Context().Deadline(); !bounded {
			t.Fatal("unbounded provider request")
		}
		res := svixFixtureResponse(200, bodies[request])
		request++
		return res, nil
	})
	ctx := context.WithValue(context.Background(), callerTokenKey{}, "caller_token")
	ctx = httptrace.WithClientTrace(ctx, &httptrace.ClientTrace{GotConn: func(httptrace.GotConnInfo) {}})
	m := ScopedMetadata{Source: source, Resolve: func(_ context.Context, org uuid.UUID) (MetadataScope, error) {
		if org != cfg.Scope.Organization {
			t.Fatal("unexpected org")
		}
		return cfg.Scope, nil
	}}
	rows, err := m.ListEndpoints(ctx, cfg.Scope.Organization)
	if err != nil || len(rows) != 1 || rows[0].ID != "ep_abc" || len(rows[0].EventTypes) != 1 || request != 1 {
		t.Fatalf("list: %v, err=%v, requests=%d", rows, err, request)
	}
	row, key, err := m.GetEndpointWithSecret(ctx, cfg.Scope.Organization, "legacy:uid")
	if err != nil || row.ID != "ep_abc" || key != svixFixtureKey || request != len(paths) {
		t.Fatalf("detail did not verify both reads: ID=%q err=%v, requests=%d", row.ID, err, request)
	}
}

func TestSvixMetadataRejectsInvalidConfiguration(t *testing.T) {
	for name, mutate := range map[string]func(*SvixMetadataConfig){
		"insecure origin": func(c *SvixMetadataConfig) { c.Origin = "http://svix.example.invalid" },
		"path prefix":     func(c *SvixMetadataConfig) { c.Origin += "/v1" },
		"query":           func(c *SvixMetadataConfig) { c.Origin += "?foo=bar" },
		"fragment":        func(c *SvixMetadataConfig) { c.Origin += "#" },
		"userinfo":        func(c *SvixMetadataConfig) { c.Origin = "https://user@svix.example.invalid" },
		"no environment":  func(c *SvixMetadataConfig) { c.Environment = "" },
		"no token":        func(c *SvixMetadataConfig) { c.EnvironmentToken = "" },
		"header input":    func(c *SvixMetadataConfig) { c.EnvironmentToken += "\r\nX-Test: 1" },
		"wrong app":       func(c *SvixMetadataConfig) { c.Scope.ProviderApp = uuid.NewString() },
		"no generation":   func(c *SvixMetadataConfig) { c.Scope.Generation = uuid.Nil },
	} {
		t.Run(name, func(t *testing.T) {
			cfg := svixFixtureConfig()
			mutate(&cfg)
			if source, err := NewSvixMetadataSource(cfg); source != nil || err != errMetadataUnverified {
				t.Fatal("accepted unusable binding")
			}
		})
	}
}

func TestSvixMetadataRejectsChangedScopeAndInvalidReadsBeforeTransport(t *testing.T) {
	ctx := context.Background()
	cfg := svixFixtureConfig()
	source := svixWithFixture(t, cfg, func(*http.Request) (*http.Response, error) {
		t.Fatal("unbound request reached transport")
		return nil, errors.New("unexpected request")
	})
	scope := cfg.Scope
	scope.Generation = uuid.New()
	if _, _, err := source.List(ctx, scope, 1); err != errMetadataUnverified {
		t.Fatal("accepted changed generation")
	}
	scope = cfg.Scope
	scope.Organization = uuid.New()
	scope.ProviderApp = scope.Organization.String()
	if _, err := source.Lookup(ctx, scope, "ep_abc"); err != errMetadataUnverified {
		t.Fatal("accepted another tenant scope")
	}
	scope = cfg.Scope
	scope.ProviderApp = uuid.NewString()
	if _, err := source.SigningKey(ctx, scope, "ep_abc"); err != errMetadataUnverified {
		t.Fatal("accepted changed application")
	}
	if _, err := source.SigningKey(ctx, cfg.Scope, "legacy:uid"); err != errMetadataUnverified {
		t.Fatal("accepted alias for secret")
	}
	if _, err := source.Lookup(ctx, cfg.Scope, "ep_abc/secret"); err != errMetadataUnverified {
		t.Fatal("accepted path injection")
	}
	if _, _, err := source.List(ctx, cfg.Scope, maxMetadataEndpoints+1); err != errMetadataUnverified {
		t.Fatal("accepted excessive limit")
	}
	cancelled, cancel := context.WithCancel(ctx)
	cancel()
	if _, err := source.Lookup(cancelled, cfg.Scope, "ep_abc"); err != errMetadataUnverified {
		t.Fatal("accepted cancelled request")
	}
}

func TestSvixMetadataRejectsReplyAfterCancellation(t *testing.T) {
	cfg := svixFixtureConfig()
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	source := svixWithFixture(t, cfg, func(*http.Request) (*http.Response, error) {
		cancel()
		return svixFixtureResponse(http.StatusOK, svixFixtureRow), nil
	})
	row, err := source.Lookup(ctx, cfg.Scope, "ep_abc")
	if err != errMetadataUnverified || row.ID != "" {
		t.Fatal("returned an endpoint from a canceled read")
	}
}

func TestSvixMetadataOnlyAcceptsCompleteBoundedInventory(t *testing.T) {
	for name, body := range map[string]string{
		"incomplete":    `{"data":[` + svixFixtureRow + `],"done":false,"iterator":"ep_abc"}`,
		"missing done":  `{"data":[]}`,
		"cursor":        `{"data":[],"done":true,"iterator":"ep_abc"}`,
		"ambiguous":     `{"data":[],"done":false,"done":true}`,
		"wrong case":    `{"data":[],"Done":true}`,
		"null array":    `{"data":null,"done":true}`,
		"over limit":    `{"data":[` + svixFixtureRow + `,` + strings.ReplaceAll(strings.ReplaceAll(svixFixtureRow, "ep_abc", "ep_other"), "legacy:uid", "other-uid") + `],"done":true}`,
		"duplicate ID":  `{"data":[` + svixFixtureRow + `,` + svixFixtureRow + `],"done":true}`,
		"duplicate UID": `{"data":[` + svixFixtureRow + `,` + strings.ReplaceAll(svixFixtureRow, "ep_abc", "ep_other") + `],"done":true}`,
		"trailing":      `{"data":[],"done":true} {}`,
		"oversized":     strings.Repeat(" ", maxSvixListBody) + `{"data":[],"done":true}`,
	} {
		t.Run(name, func(t *testing.T) {
			cfg := svixFixtureConfig()
			source := svixWithFixture(t, cfg, func(*http.Request) (*http.Response, error) { return svixFixtureResponse(200, body), nil })
			limit := 2
			if name == "over limit" {
				limit = 1
			}
			if rows, complete, err := source.List(context.Background(), cfg.Scope, limit); rows != nil || complete || err != errMetadataUnverified {
				t.Fatal("returned an ambiguous inventory")
			}
		})
	}
	cfg := svixFixtureConfig()
	source := svixWithFixture(t, cfg, func(*http.Request) (*http.Response, error) {
		return svixFixtureResponse(200, `{"data":[],"done":true,"iterator":null}`), nil
	})
	if rows, complete, err := source.List(context.Background(), cfg.Scope, 1); rows == nil || len(rows) != 0 || !complete || err != nil {
		t.Fatalf("did not confirm empty inventory: rows=%v complete=%t err=%v", rows, complete, err)
	}
}

func TestSvixMetadataFailsClosedOnAmbiguousLookup(t *testing.T) {
	for _, tc := range []struct {
		name, id, body string
		status         int
	}{
		{"mismatched alias", "unrelated", svixFixtureRow, 200},
		{"canonical masquerade", "ep_other", strings.ReplaceAll(svixFixtureRow, "legacy:uid", "ep_other"), 200},
		{"duplicate endpoint", "ep_abc", strings.Replace(svixFixtureRow, `"id":`, `"id":"ep_other","id":`, 1), 200},
		{"invalid timestamps", "ep_abc", strings.ReplaceAll(svixFixtureRow, "2026-01-01T00:00:00Z", "invalid"), 200},
		{"missing scope or endpoint", "ep_abc", `{"code":"404","detail":"Not Found"}`, 404},
		{"rate limit", "ep_abc", `{"code":"429"}`, 429},
		{"redirect", "ep_abc", svixFixtureRow, 302},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cfg := svixFixtureConfig()
			calls := 0
			source := svixWithFixture(t, cfg, func(*http.Request) (*http.Response, error) {
				calls++
				res := svixFixtureResponse(tc.status, tc.body)
				if tc.status == 302 {
					res.Header.Set("Location", "https://other.example.invalid/")
				}
				return res, nil
			})
			if row, err := source.Lookup(context.Background(), cfg.Scope, tc.id); row.ID != "" || err != errMetadataUnverified || calls != 1 {
				t.Fatalf("ambiguous lookup: id=%q err=%v calls=%d", row.ID, err, calls)
			}
		})
	}
}

func TestSvixMetadataRejectsMalformedOrOversizedKeys(t *testing.T) {
	for name, body := range map[string]string{
		"null":                `{"key":null}`,
		"duplicate":           `{"key":"whsec_one","key":"whsec_two"}`,
		"missing":             `{}`,
		"unexpected identity": `{"id":"ep_other","key":"whsec_one"}`,
		"whitespace":          `{"key":"whsec_bad key"}`,
		"long key":            `{"key":"whsec_` + strings.Repeat("x", 1024) + `"}`,
		"long body":           strings.Repeat(" ", maxSvixSecretBody) + `{"key":"whsec_one"}`,
	} {
		t.Run(name, func(t *testing.T) {
			cfg := svixFixtureConfig()
			source := svixWithFixture(t, cfg, func(*http.Request) (*http.Response, error) { return svixFixtureResponse(200, body), nil })
			if key, err := source.SigningKey(context.Background(), cfg.Scope, "ep_abc"); key != (MetadataKey{}) || err != errMetadataUnverified {
				t.Fatal("disclosed an unverified key")
			}
		})
	}
}
