package delivery

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/base64"
	json "encoding/json/v2"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
)

const (
	webhookAuthorityPath   = "/internal/kbk/v1/webhook-authority/read"
	webhookAuthorityHeader = "X-Kaiten-Kbk-Webhook-Read-Key"
	webhookAuthorityPrefix = "kbk_war_v1_"
	maxAuthorityReply      = 8 << 10
)

// FleetKbKAuthority is a client for a proposed narrow KbK operation, not a
// client for the legacy generic metric/reporting endpoints. Construction does
// not connect or select this client in either serving profile.
type FleetKbKAuthority struct {
	installation InstallationAuthority
	endpoint     string
	authenticate func(*http.Request)
	client       *http.Client
}

var _ Authority = (*FleetKbKAuthority)(nil)

// NewFleetKbKAuthority takes the configured KbK HTTPS origin and a separate
// per-fleet read-only key. The issuer must authorize this exact fleet and
// operation; a correctly shaped key alone does not prove the issuer exists.
func NewFleetKbKAuthority(installation InstallationAuthority, origin, readKey string) (*FleetKbKAuthority, error) {
	endpoint, ok := authorityEndpoint(origin)
	if !installation.valid() || !ok || !validAuthorityKey(readKey) {
		return nil, errKbKAuthority
	}
	return &FleetKbKAuthority{
		installation: installation, endpoint: endpoint,
		authenticate: func(req *http.Request) { req.Header.Set(webhookAuthorityHeader, readKey) },
		client: &http.Client{
			Timeout: readDeadline,
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
			Transport: &http.Transport{
				DialContext:            (&net.Dialer{Timeout: readDeadline}).DialContext,
				TLSClientConfig:        &tls.Config{MinVersion: tls.VersionTLS12},
				TLSHandshakeTimeout:    readDeadline,
				ResponseHeaderTimeout:  readDeadline,
				IdleConnTimeout:        30 * time.Second,
				MaxResponseHeaderBytes: 8 << 10,
				DisableCompression:     true,
			},
		},
	}, nil
}

var authorityHost = regexp.MustCompile(`^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$`)

func authorityEndpoint(origin string) (string, bool) {
	if len(origin) > 270 {
		return "", false
	}
	u, err := url.Parse(origin)
	if err != nil || u.Scheme != "https" || (origin != "https://"+u.Host && origin != "https://"+u.Host+"/") {
		return "", false
	}
	host := u.Hostname()
	if len(host) > 253 || !authorityHost.MatchString(host) {
		return "", false
	}
	if u.Host != host {
		port, err := strconv.ParseUint(u.Port(), 10, 16)
		if err != nil || port == 0 || u.Host != host+":"+u.Port() {
			return "", false
		}
	}
	return "https://" + u.Host + webhookAuthorityPath, true
}

func validAuthorityKey(key string) bool {
	encoded, ok := strings.CutPrefix(key, webhookAuthorityPrefix)
	if !ok || len(encoded) != base64.RawURLEncoding.EncodedLen(32) {
		return false
	}
	decoded, err := base64.RawURLEncoding.Strict().DecodeString(encoded)
	return err == nil && len(decoded) == 32 && base64.RawURLEncoding.EncodeToString(decoded) == encoded
}

type webhookAuthorityBinding struct {
	VendorOrg   uuid.UUID `json:"vendorOrg"`
	Instance    uuid.UUID `json:"instance"`
	Deployment  uuid.UUID `json:"deployment"`
	Entitlement uuid.UUID `json:"entitlement"`
	ProviderApp string    `json:"providerApp"`
}

func wireAuthorityBinding(b Binding) webhookAuthorityBinding {
	return webhookAuthorityBinding{VendorOrg: b.VendorOrganization, Instance: b.Instance, Deployment: b.Deployment,
		Entitlement: b.Entitlement, ProviderApp: b.ProviderApp}
}

type authorityGrant struct {
	present bool
	value   *int64
}

func (g *authorityGrant) UnmarshalJSON(data []byte) error {
	g.present = true
	return json.Unmarshal(data, &g.value)
}

type fleetAuthorityReply struct {
	Binding      webhookAuthorityBinding `json:"binding"`
	Effect       Effect                  `json:"effect"`
	AssignmentID uuid.UUID               `json:"assignmentId"`
	Revision     int64                   `json:"revision"`
	State        CommercialState         `json:"state"`
	StartsAt     time.Time               `json:"startsAt"`
	EndsAt       time.Time               `json:"endsAt"`
	ObservedAt   time.Time               `json:"observedAt"`
	Grant        authorityGrant          `json:"grant"`
}

func (r *FleetKbKAuthority) Read(ctx context.Context, binding Binding, effect Effect) (Snapshot, error) {
	if r == nil || r.client == nil || ctx.Err() != nil || !r.installation.accepts(binding, effect) {
		return Snapshot{}, errKbKAuthority
	}
	bounded, cancel := context.WithTimeout(ctx, readDeadline)
	defer cancel()
	wire := wireAuthorityBinding(binding)
	body, err := json.Marshal(struct {
		Binding webhookAuthorityBinding `json:"binding"`
		Effect  Effect                  `json:"effect"`
	}{wire, effect})
	if err != nil {
		return Snapshot{}, errKbKAuthority
	}
	req, err := http.NewRequestWithContext(effectContext{bounded}, http.MethodPost, r.endpoint, bytes.NewReader(body))
	if err != nil {
		return Snapshot{}, errKbKAuthority
	}
	req.GetBody = nil
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept-Encoding", "identity")
	req.Header.Set("Cache-Control", "no-store")
	r.authenticate(req)
	resp, err := r.client.Do(req)
	if err != nil {
		return Snapshot{}, errKbKAuthority
	}
	defer resp.Body.Close()
	if ctx.Err() != nil || bounded.Err() != nil || resp.StatusCode != http.StatusOK || resp.ContentLength > maxAuthorityReply ||
		!exactAuthorityHeader(resp.Header, "Content-Type", "application/json") || !exactAuthorityHeader(resp.Header, "Cache-Control", "no-store") ||
		len(resp.Header.Values("Content-Encoding")) != 0 {
		return Snapshot{}, errKbKAuthority
	}
	payload, err := io.ReadAll(io.LimitReader(resp.Body, maxAuthorityReply+1))
	if err != nil || len(payload) > maxAuthorityReply || bounded.Err() != nil {
		return Snapshot{}, errKbKAuthority
	}
	var reply fleetAuthorityReply
	if err := json.Unmarshal(payload, &reply, json.RejectUnknownMembers(true)); err != nil || reply.Binding != wire || !reply.Grant.present {
		return Snapshot{}, errKbKAuthority
	}
	out := Snapshot{Binding: binding, Effect: reply.Effect, AssignmentID: reply.AssignmentID, Revision: reply.Revision,
		State: reply.State, StartsAt: reply.StartsAt, EndsAt: reply.EndsAt, ObservedAt: reply.ObservedAt, Grant: reply.Grant.value}
	if ctx.Err() != nil || bounded.Err() != nil || !validKbKSnapshot(out, binding, effect) {
		return Snapshot{}, errKbKAuthority
	}
	return out, nil
}

func exactAuthorityHeader(h http.Header, name, value string) bool {
	values := h.Values(name)
	return len(values) == 1 && values[0] == value
}
