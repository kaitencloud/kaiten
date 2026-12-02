package account

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/base64"
	json "encoding/json/v2"
	"errors"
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
	kbkPlanUsagePath   = "/internal/kbk/v1/plan-usage/read"
	kbkReadKeyHeader   = "X-Kaiten-Kbk-Plan-Usage-Key"
	kbkReadKeyPrefix   = "kbk_pur_v1_"
	maxKBKResponseBody = 32 << 10
	maxKBKHeaders      = 8 << 10
)

var kbkOriginHost = regexp.MustCompile(`^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$`)

// KbKPlanUsageConfig is installation-owned, not tenant or request input.
// Origin must be the trusted HTTPS KbK origin, without a path prefix.
type KbKPlanUsageConfig struct {
	Origin                  string
	VendorOrg, DeploymentID uuid.UUID
}

// KbKPlanUsageSource implements the proposed v1 read contract, not any legacy
// KbK endpoint. It is unselected; there is no matching server in the baseline.
type KbKPlanUsageSource struct {
	endpoint                string
	vendorOrg, deploymentID uuid.UUID
	authenticate            func(*http.Request)
	client                  *http.Client
}

var _ BoundBillingSource = (*KbKPlanUsageSource)(nil)

// NewKbKPlanUsageSource accepts exactly one separately supplied, dedicated
// credential. It does not discover credentials, use process proxy settings, or
// accept custom HTTP clients. Construction does not perform a network call.
func NewKbKPlanUsageSource(cfg KbKPlanUsageConfig, readKey string) (*KbKPlanUsageSource, error) {
	if cfg.VendorOrg == uuid.Nil || cfg.DeploymentID == uuid.Nil {
		return nil, errors.New("invalid KbK Plan & usage installation pins")
	}
	endpoint, ok := kbkPlanUsageEndpoint(cfg.Origin)
	if !ok {
		return nil, errors.New("invalid KbK Plan & usage HTTPS origin")
	}
	if !validKBKReadKey(readKey) {
		return nil, errors.New("invalid dedicated KbK Plan & usage credential")
	}

	return &KbKPlanUsageSource{
		endpoint: endpoint, vendorOrg: cfg.VendorOrg, deploymentID: cfg.DeploymentID,
		// Do not retain the credential as a printable config or struct field.
		authenticate: func(req *http.Request) { req.Header.Set(kbkReadKeyHeader, readKey) },
		client: &http.Client{
			Timeout: readTimeout,
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
			Transport: &http.Transport{
				DialContext:            (&net.Dialer{Timeout: readTimeout}).DialContext,
				TLSClientConfig:        &tls.Config{MinVersion: tls.VersionTLS12},
				TLSHandshakeTimeout:    readTimeout,
				ResponseHeaderTimeout:  readTimeout,
				MaxResponseHeaderBytes: maxKBKHeaders,
				IdleConnTimeout:        30 * time.Second,
				DisableCompression:     true,
			},
		},
	}, nil
}

func kbkPlanUsageEndpoint(origin string) (string, bool) {
	if len(origin) > 270 {
		return "", false
	}
	u, err := url.Parse(origin)
	if err != nil || u.Scheme != "https" || (origin != "https://"+u.Host && origin != "https://"+u.Host+"/") {
		return "", false
	}
	host := u.Hostname()
	if len(host) > 253 || !kbkOriginHost.MatchString(host) {
		return "", false
	}
	if u.Host != host {
		port, err := strconv.ParseUint(u.Port(), 10, 16)
		if err != nil || port == 0 || u.Host != host+":"+u.Port() {
			return "", false
		}
	}
	return "https://" + u.Host + kbkPlanUsagePath, true
}

func validKBKReadKey(key string) bool {
	enc := base64.RawURLEncoding.Strict()
	suffix, ok := strings.CutPrefix(key, kbkReadKeyPrefix)
	if !ok || len(suffix) != enc.EncodedLen(32) {
		return false
	}
	decoded, err := enc.DecodeString(suffix)
	return err == nil && len(decoded) == 32 && enc.EncodeToString(decoded) == suffix
}

// ReadBoundBilling sends one read for the exact registry binding, without any
// caller context values or headers. A missing or invalid remote reply is never
// an authoritative absence. Provider errors, headers and bodies stay private.
func (s *KbKPlanUsageSource) ReadBoundBilling(ctx context.Context, binding BillingBinding) (BillingSnapshot, error) {
	if s == nil || s.client == nil || ctx.Err() != nil || binding.VendorOrg != s.vendorOrg || binding.DeploymentID != s.deploymentID ||
		binding.TenantID == uuid.Nil || binding.Generation == uuid.Nil || binding.InstanceID == uuid.Nil || binding.CustomerID == uuid.Nil {
		return BillingSnapshot{}, errBillingUnverified
	}
	bounded, cancel := context.WithTimeout(ctx, readTimeout)
	defer cancel()

	body, err := json.Marshal(newKBKBindingV1(binding))
	if err != nil {
		return BillingSnapshot{}, errBillingUnverified
	}
	req, err := http.NewRequestWithContext(withoutValues{bounded}, http.MethodPost, s.endpoint, bytes.NewReader(body))
	if err != nil {
		return BillingSnapshot{}, errBillingUnverified
	}
	req.GetBody = nil // No replay of this request body by the transport.
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept-Encoding", "identity")
	req.Header.Set("Cache-Control", "no-store")
	s.authenticate(req)
	resp, err := s.client.Do(req)
	if err != nil {
		return BillingSnapshot{}, errBillingUnverified
	}
	defer resp.Body.Close()
	if bounded.Err() != nil || resp.StatusCode != http.StatusOK || resp.ContentLength > maxKBKResponseBody ||
		!singleHeader(resp.Header, "Content-Type", "application/json") || !singleHeader(resp.Header, "Cache-Control", "no-store") ||
		len(resp.Header.Values("Content-Encoding")) != 0 {
		return BillingSnapshot{}, errBillingUnverified
	}
	payload, err := io.ReadAll(io.LimitReader(resp.Body, maxKBKResponseBody+1))
	if err != nil || len(payload) > maxKBKResponseBody || bounded.Err() != nil {
		return BillingSnapshot{}, errBillingUnverified
	}
	var reply kbkSnapshotV1
	if err := json.Unmarshal(payload, &reply, json.RejectUnknownMembers(true)); err != nil {
		return BillingSnapshot{}, errBillingUnverified
	}
	snapshot, ok := reply.verifiedSnapshot(binding)
	if !ok || bounded.Err() != nil {
		return BillingSnapshot{}, errBillingUnverified
	}
	return snapshot, nil
}

func singleHeader(h http.Header, name, value string) bool {
	values := h.Values(name)
	return len(values) == 1 && values[0] == value
}
