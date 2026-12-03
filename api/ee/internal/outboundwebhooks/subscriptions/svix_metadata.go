package subscriptions

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"io"
	"mime"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
)

const (
	maxSvixListBody     = 512 * 1024
	maxSvixEndpointBody = 32 * 1024
	maxSvixSecretBody   = 4 * 1024
)

var svixBearerToken = regexp.MustCompile(`^[A-Za-z0-9._~+/-]+=*$`)

// SvixMetadataConfig is trusted installation configuration, not caller input.
// Environment identifies the deployment's Svix environment; EnvironmentToken
// must be dedicated to reads in that environment. Svix scopes requests to the
// environment via the token, not an environment identifier in the URL. The
// installation must attest the origin/token/environment/app binding before
// constructing this source. Replace the source on rotation or remapping.
type SvixMetadataConfig struct {
	Origin           string
	Environment      string
	EnvironmentToken string
	Scope            MetadataScope
}

// NewSvixMetadataSource constructs an inert reader for exactly one scoped app
// generation. No request is made until a MetadataSource method is called.
func NewSvixMetadataSource(cfg SvixMetadataConfig) (MetadataSource, error) {
	origin, err := url.Parse(cfg.Origin)
	if err != nil || len(cfg.Origin) > 2048 || origin.Scheme != "https" || origin.Hostname() == "" ||
		(origin.Path != "" && origin.Path != "/") || origin.RawPath != "" || origin.Opaque != "" ||
		origin.User != nil || origin.ForceQuery || origin.RawQuery != "" || strings.Contains(cfg.Origin, "#") ||
		!endpointID.MatchString(cfg.Environment) || len(cfg.EnvironmentToken) > 4096 || !svixBearerToken.MatchString(cfg.EnvironmentToken) ||
		cfg.Scope.Organization == uuid.Nil || cfg.Scope.Generation == uuid.Nil || cfg.Scope.ProviderApp != cfg.Scope.Organization.String() {
		return nil, errMetadataUnverified
	}
	token := cfg.EnvironmentToken
	return &svixMetadataSource{
		origin: *origin,
		scope:  cfg.Scope,
		authenticate: func(req *http.Request) {
			req.Header.Set("Authorization", "Bearer "+token)
		},
		client: http.Client{
			Transport: &http.Transport{
				DialContext:            (&net.Dialer{Timeout: providerDeadline}).DialContext,
				TLSClientConfig:        &tls.Config{MinVersion: tls.VersionTLS12},
				TLSHandshakeTimeout:    providerDeadline,
				ResponseHeaderTimeout:  providerDeadline,
				DisableCompression:     true,
				DisableKeepAlives:      true,
				MaxResponseHeaderBytes: 16 * 1024,
			},
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
			Timeout:       providerDeadline,
		},
	}, nil
}

type svixMetadataSource struct {
	origin       url.URL
	scope        MetadataScope
	authenticate func(*http.Request)
	client       http.Client
}

var _ MetadataSource = (*svixMetadataSource)(nil)

func (s *svixMetadataSource) List(ctx context.Context, scope MetadataScope, limit int) ([]MetadataEndpoint, bool, error) {
	if limit < 1 || limit > maxMetadataEndpoints {
		return nil, false, errMetadataUnverified
	}
	page, err := s.get(ctx, scope, "", "limit="+strconv.Itoa(limit), maxSvixListBody)
	if err != nil {
		return nil, false, err
	}
	var done bool
	data := bytes.TrimSpace(page["data"])
	if json.Unmarshal(page["done"], &done) != nil || !done ||
		!svixNullOrMissing(page["iterator"]) || len(data) == 0 || data[0] != '[' {
		return nil, false, errMetadataUnverified
	}

	// Stream the bounded array so an overfull page cannot allocate an
	// unbounded slice of provider rows. Never return a partial inventory.
	dec := json.NewDecoder(bytes.NewReader(data))
	if _, err := dec.Token(); err != nil {
		return nil, false, errMetadataUnverified
	}
	rows := make([]MetadataEndpoint, 0, limit)
	ids := make(map[string]struct{}, limit)
	aliases := make(map[string]struct{}, limit)
	remaining := maxMetadataText
	for dec.More() {
		var raw json.RawMessage
		if len(rows) == limit || dec.Decode(&raw) != nil || len(raw) > maxSvixEndpointBody {
			return nil, false, errMetadataUnverified
		}
		row, err := decodeSvixEndpoint(scope, svixObject(raw), &remaining)
		if err != nil {
			return nil, false, err
		}
		if _, duplicate := ids[row.ID]; duplicate {
			return nil, false, errMetadataUnverified
		}
		ids[row.ID] = struct{}{}
		if row.UID != "" {
			if _, duplicate := aliases[row.UID]; duplicate {
				return nil, false, errMetadataUnverified
			}
			aliases[row.UID] = struct{}{}
		}
		rows = append(rows, row)
	}
	if _, err := dec.Token(); err != nil || ctx.Err() != nil {
		return nil, false, errMetadataUnverified
	}
	return rows, true, nil
}

func (s *svixMetadataSource) Lookup(ctx context.Context, scope MetadataScope, id string) (MetadataEndpoint, error) {
	if !endpointID.MatchString(id) {
		return MetadataEndpoint{}, errMetadataUnverified
	}
	obj, err := s.get(ctx, scope, "/"+id, "", maxSvixEndpointBody)
	if err != nil {
		return MetadataEndpoint{}, err
	}
	remaining := maxMetadataText
	row, err := decodeSvixEndpoint(scope, obj, &remaining)
	if err != nil || ctx.Err() != nil || (id != row.ID && (canonicalEndpointID(id) || id != row.UID)) {
		return MetadataEndpoint{}, errMetadataUnverified
	}
	return row, nil
}

func (s *svixMetadataSource) SigningKey(ctx context.Context, scope MetadataScope, canonicalID string) (MetadataKey, error) {
	if !canonicalEndpointID(canonicalID) {
		return MetadataKey{}, errMetadataUnverified
	}
	obj, err := s.get(ctx, scope, "/"+canonicalID+"/secret", "", maxSvixSecretBody)
	if err != nil {
		return MetadataKey{}, err
	}
	var key string
	if len(obj) != 1 || json.Unmarshal(obj["key"], &key) != nil || len(key) > 1024 ||
		!strings.HasPrefix(key, "whsec_") || !svixBearerToken.MatchString(strings.TrimPrefix(key, "whsec_")) || ctx.Err() != nil {
		return MetadataKey{}, errMetadataUnverified
	}
	return MetadataKey{Scope: scope, ID: canonicalID, Key: key}, nil
}

func (s *svixMetadataSource) get(ctx context.Context, scope MetadataScope, suffix, query string, maxBody int64) (map[string]json.RawMessage, error) {
	if scope != s.scope || ctx.Err() != nil {
		return nil, errMetadataUnverified
	}
	// Keep caller cancellation/deadlines, but no trace hooks, principals,
	// forwarded headers or other ambient request values.
	bounded, cancel := context.WithTimeout(ctx, providerDeadline)
	defer cancel()
	requestURL := s.origin
	// The app is an exact validated UUID and callers of get supply only
	// fixed suffixes or a validated endpoint segment (all URL path-safe).
	requestURL.Path = "/api/v1/app/" + s.scope.ProviderApp + "/endpoint" + suffix
	requestURL.RawQuery = query
	req, err := http.NewRequestWithContext(targetContext{bounded}, http.MethodGet, requestURL.String(), nil)
	if err != nil {
		return nil, errMetadataUnverified
	}
	s.authenticate(req)
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Cache-Control", "no-store")
	res, err := s.client.Do(req)
	if err != nil {
		return nil, errMetadataUnverified
	}
	defer res.Body.Close()
	mediaType, _, err := mime.ParseMediaType(res.Header.Get("Content-Type"))
	// The pinned error fixture uses the same status/body for different
	// missing resources. A 404 alone cannot prove absence in this scope.
	if res.StatusCode != http.StatusOK || err != nil || mediaType != "application/json" ||
		len(res.Header.Values("Content-Type")) != 1 || len(res.Header.Values("Content-Encoding")) != 0 ||
		res.ContentLength > maxBody || bounded.Err() != nil || ctx.Err() != nil {
		return nil, errMetadataUnverified
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, maxBody+1))
	if err != nil || int64(len(body)) > maxBody || !utf8.Valid(body) || bounded.Err() != nil || ctx.Err() != nil {
		return nil, errMetadataUnverified
	}
	if obj := svixObject(body); obj != nil && bounded.Err() == nil && ctx.Err() == nil {
		return obj, nil
	}
	return nil, errMetadataUnverified
}

// Exact, duplicate-free JSON field names for the envelope and every projected
// object. Do not use encoding/json's case-insensitive struct matching or its
// last-duplicate-wins map decoding at this boundary.
func svixObject(raw []byte) map[string]json.RawMessage {
	dec := json.NewDecoder(bytes.NewReader(raw))
	if token, err := dec.Token(); err != nil || token != json.Delim('{') {
		return nil
	}
	fields := make(map[string]json.RawMessage)
	for dec.More() {
		token, err := dec.Token()
		name, ok := token.(string)
		if err != nil || !ok || len(fields) == 64 || fields[name] != nil {
			return nil
		}
		var value json.RawMessage
		if dec.Decode(&value) != nil {
			return nil
		}
		fields[name] = value
	}
	if _, err := dec.Token(); err != nil {
		return nil
	}
	if _, err := dec.Token(); err != io.EOF {
		return nil
	}
	return fields
}

func decodeSvixEndpoint(scope MetadataScope, fields map[string]json.RawMessage, remaining *int) (MetadataEndpoint, error) {
	row := MetadataEndpoint{Scope: scope}
	if json.Unmarshal(fields["id"], &row.ID) != nil || json.Unmarshal(fields["url"], &row.URL) != nil ||
		json.Unmarshal(fields["createdAt"], &row.CreatedAt) != nil || json.Unmarshal(fields["updatedAt"], &row.UpdatedAt) != nil {
		return MetadataEndpoint{}, errMetadataUnverified
	}
	// filterTypes can be omitted or null for an unfiltered endpoint. UID
	// is optional; never treat a UID in the canonical namespace as an alias.
	if raw := fields["filterTypes"]; len(raw) > 0 && json.Unmarshal(raw, &row.EventTypes) != nil {
		return MetadataEndpoint{}, errMetadataUnverified
	}
	if raw := fields["uid"]; !svixNullOrMissing(raw) && (json.Unmarshal(raw, &row.UID) != nil || row.UID == "") {
		return MetadataEndpoint{}, errMetadataUnverified
	}
	if !validMetadataEndpoint(scope, row, remaining) {
		return MetadataEndpoint{}, errMetadataUnverified
	}
	return row, nil
}

func svixNullOrMissing(raw json.RawMessage) bool {
	return len(raw) == 0 || bytes.Equal(raw, []byte("null"))
}
