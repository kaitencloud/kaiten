// Command mcp-oauth-gateway is the Cloud-only OAuth edge for the separate MCP worker.
package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"regexp"
	"strings"
	"time"
)

const (
	mcpPath      = "/mcp"
	metadataPath = "/.well-known/oauth-protected-resource" + mcpPath
	maxBodyBytes = 1 << 20
)

var (
	httpsOrigin   = regexp.MustCompile(`^https://[a-z0-9-]+(?:.[a-z0-9-]+)+$`)
	privateWorker = regexp.MustCompile(`^http://[a-z0-9-]+(?:.[a-z0-9-]+)*:8000/mcp$`)
	clientID      = regexp.MustCompile(`^[A-Za-z0-9_.~-]+$`)
	orgID         = regexp.MustCompile(`^org_[A-Za-z0-9]+$`)
)

type config struct {
	resource, issuer, worker, organization, exchangeClientID, exchangeSecret string
	clients                                                                  map[string]bool
}

func (c config) apiAudience() string { return strings.TrimSuffix(c.resource, mcpPath) + "/api" }

func loadConfig(get func(string) string) (config, error) {
	c := config{
		resource: get("MCP_GATEWAY_RESOURCE"), worker: get("MCP_GATEWAY_WORKER"),
		issuer: get("MCP_CLERK_ISSUER"), organization: get("MCP_CLERK_ORGANIZATION"),
		exchangeClientID: get("MCP_CLERK_EXCHANGE_CLIENT_ID"), exchangeSecret: get("MCP_CLERK_EXCHANGE_CLIENT_SECRET"),
		clients: make(map[string]bool),
	}
	if !strings.HasSuffix(c.resource, mcpPath) || !httpsOrigin.MatchString(strings.TrimSuffix(c.resource, mcpPath)) ||
		!httpsOrigin.MatchString(c.issuer) || !privateWorker.MatchString(c.worker) ||
		!orgID.MatchString(c.organization) || !clientID.MatchString(c.exchangeClientID) || strings.TrimSpace(c.exchangeSecret) == "" {
		return config{}, errors.New("configure the canonical resource, private worker, Clerk issuer, organization and exchange credentials")
	}
	for _, value := range strings.Split(get("MCP_CLERK_CLIENT_IDS"), ",") {
		id := strings.TrimSpace(value)
		if !clientID.MatchString(id) || id == c.exchangeClientID {
			return config{}, errors.New("configure at least one pre-registered public client, separate from the exchange client")
		}
		c.clients[id] = true
	}
	return c, nil
}

func safeTransport() *http.Transport {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = nil
	transport.DisableCompression = true
	transport.ResponseHeaderTimeout = 15 * time.Second
	return transport
}

func newGateway(c config, broker *clerk, transport http.RoundTripper) http.Handler {
	worker, _ := url.Parse(c.worker) // Validated before startup.
	origin := strings.TrimSuffix(c.resource, mcpPath)
	host := strings.TrimPrefix(origin, "https://")
	challenge := `Bearer resource_metadata="` + origin + metadataPath + `", scope="` + organizationScope + `"`
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet && r.URL.EscapedPath() == "/health" && r.URL.RawQuery == "" {
			w.WriteHeader(http.StatusOK)
			return
		}
		path := r.URL.EscapedPath()
		if (path != mcpPath && path != metadataPath) || r.URL.RawQuery != "" || r.URL.ForceQuery {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		origins := r.Header.Values("Origin")
		if r.Host != host || (len(origins) != 0 && (len(origins) != 1 || origins[0] != origin)) {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		if path == metadataPath {
			if r.Method != http.MethodGet {
				w.Header().Set("Allow", "GET")
				w.WriteHeader(http.StatusMethodNotAllowed)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"resource": c.resource, "authorization_servers": []string{c.issuer},
				"scopes_supported": []string{organizationScope}, "bearer_methods_supported": []string{"header"},
			})
			return
		}
		if r.Method != http.MethodPost && r.Method != http.MethodGet && r.Method != http.MethodDelete {
			w.Header().Set("Allow", "GET, POST, DELETE")
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		bearer := r.Header.Values("Authorization")
		var apiToken string
		var err = errInvalidToken
		if len(bearer) == 1 {
			scheme, value, found := strings.Cut(bearer[0], " ")
			if found && strings.EqualFold(scheme, "Bearer") && !strings.ContainsAny(value, " ,\t\r\n") {
				apiToken, err = broker.delegate(r.Context(), value)
			}
		}
		if errors.Is(err, errInvalidToken) {
			w.Header().Set("WWW-Authenticate", challenge)
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		if err != nil {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBodyBytes))
		if err != nil {
			var tooLarge *http.MaxBytesError
			if errors.As(err, &tooLarge) {
				w.WriteHeader(http.StatusRequestEntityTooLarge)
			} else {
				w.WriteHeader(http.StatusBadRequest)
			}
			return
		}
		r.Body = http.NoBody
		if len(body) != 0 {
			r.Body = io.NopCloser(bytes.NewReader(body))
		}
		r.ContentLength = int64(len(body))
		proxy := httputil.ReverseProxy{
			Transport: transport,
			Rewrite: func(p *httputil.ProxyRequest) {
				p.Out.URL.Scheme, p.Out.URL.Host = worker.Scheme, worker.Host
				p.Out.Host = host // Preserve the worker's canonical Host check.
				p.Out.Header = make(http.Header)
				p.Out.Trailer = nil
				p.Out.TransferEncoding = nil
				for _, name := range []string{"Accept", "Content-Type", "MCP-Protocol-Version", "Mcp-Session-Id", "Last-Event-Id", "Origin"} {
					for _, value := range p.In.Header.Values(name) {
						p.Out.Header.Add(name, value)
					}
				}
				p.Out.Header.Set("Authorization", "Bearer "+apiToken)
			},
			ModifyResponse: func(res *http.Response) error {
				if res.StatusCode == http.StatusUnauthorized || (res.StatusCode >= 300 && res.StatusCode < 400) {
					return errors.New("worker refused the delegated request")
				}
				res.Header.Del("Set-Cookie")
				res.Header.Del("Www-Authenticate")
				res.Header.Set("Cache-Control", "no-store")
				return nil
			},
			ErrorHandler: func(w http.ResponseWriter, _ *http.Request, _ error) {
				w.WriteHeader(http.StatusServiceUnavailable)
			},
		}
		proxy.ServeHTTP(w, r)
	})
}

func main() {
	cfg, err := loadConfig(os.Getenv)
	if err != nil {
		slog.Error("invalid MCP OAuth gateway configuration", "error", err)
		os.Exit(1)
	}
	transport := safeTransport()
	client := &http.Client{Transport: transport, Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	s := http.Server{Addr: ":8000", Handler: newGateway(cfg, newClerk(cfg, client), transport), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 32 << 10}
	if err := s.ListenAndServe(); err != nil {
		slog.Error("MCP OAuth gateway exited", "error", err)
		os.Exit(1)
	}
}
