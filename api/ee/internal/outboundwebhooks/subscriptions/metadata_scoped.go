package subscriptions

import (
	"context"
	"errors"
	"slices"
	"strings"

	"github.com/google/uuid"
)

const (
	maxMetadataEndpoints = 100
	maxMetadataText      = 256 * 1024
)

var errMetadataUnverified = errors.New("scoped webhook metadata could not be verified")

// MetadataScope is the installation's current binding, not user input.
// Generation changes on remapping; the provider app is the retained org UID.
type MetadataScope struct {
	Organization, Generation uuid.UUID
	ProviderApp              string
}

type MetadataEndpoint struct {
	Scope MetadataScope
	Endpoint
	UID string
}

// MetadataSource is the narrow read-only provider boundary. Each operation
// must verify and use the exact current scope with installation-controlled
// credentials, not just echo its input; bound decoding before allocating the
// reply. ErrNotFound from List or Lookup means proved absence in that scope,
// not a missing binding, permission error or an incomplete provider reply.
type MetadataSource interface {
	List(ctx context.Context, scope MetadataScope, limit int) (rows []MetadataEndpoint, complete bool, err error)
	Lookup(ctx context.Context, scope MetadataScope, id string) (MetadataEndpoint, error)
	SigningKey(ctx context.Context, scope MetadataScope, canonicalID string) (MetadataKey, error)
}

type MetadataKey struct {
	Scope MetadataScope
	ID    string
	Key   string
}

// ScopedMetadata verifies bound provider replies before projecting them and
// never forwards a caller credential. The source and binding resolver are not
// yet composed; no provider transport or HTTP route is activated by this type.
type ScopedMetadata struct {
	Resolve func(context.Context, uuid.UUID) (MetadataScope, error)
	Source  MetadataSource
}

var _ Metadata = ScopedMetadata{}

func (m ScopedMetadata) ListEndpoints(ctx context.Context, org uuid.UUID) ([]Endpoint, error) {
	bounded, cancel := context.WithTimeout(ctx, providerDeadline)
	defer cancel()
	isolated := targetContext{bounded}
	binding, err := m.binding(isolated, org)
	if err != nil {
		return nil, err
	}
	rows, complete, err := m.Source.List(isolated, binding, maxMetadataEndpoints)
	absent := errors.Is(err, ErrNotFound) && len(rows) == 0
	if ctx.Err() != nil || bounded.Err() != nil || (!absent && (err != nil || !complete || len(rows) > maxMetadataEndpoints)) {
		return nil, errMetadataUnverified
	}
	out := make([]Endpoint, 0, len(rows))
	seen := make(map[string]struct{}, len(rows))
	remaining := maxMetadataText
	for _, row := range rows {
		if _, duplicate := seen[row.ID]; duplicate || !validMetadataEndpoint(binding, row, &remaining) {
			return nil, errMetadataUnverified
		}
		seen[row.ID] = struct{}{}
		row.EventTypes = slices.Clone(row.EventTypes)
		out = append(out, row.Endpoint)
	}
	if !m.stillBound(ctx, isolated, binding) {
		return nil, errMetadataUnverified
	}
	if absent {
		return nil, ErrNotFound
	}
	return out, nil
}

func (m ScopedMetadata) GetEndpointWithSecret(ctx context.Context, org uuid.UUID, id string) (Endpoint, string, error) {
	if !endpointID.MatchString(id) {
		return Endpoint{}, "", errMetadataUnverified
	}
	bounded, cancel := context.WithTimeout(ctx, providerDeadline)
	defer cancel()
	isolated := targetContext{bounded}
	binding, err := m.binding(isolated, org)
	if err != nil {
		return Endpoint{}, "", err
	}
	row, err := m.Source.Lookup(isolated, binding, id)
	if errors.Is(err, ErrNotFound) && row.ID == "" && m.stillBound(ctx, isolated, binding) {
		return Endpoint{}, "", ErrNotFound
	}
	remaining := maxMetadataText
	if ctx.Err() != nil || bounded.Err() != nil || err != nil || !validMetadataEndpoint(binding, row, &remaining) || (row.ID != id && row.UID != id) {
		return Endpoint{}, "", errMetadataUnverified
	}
	row.EventTypes = slices.Clone(row.EventTypes)
	// Recheck the binding and never use the alias for the secret read: the
	// alias could be repointed after Lookup. An absent key for a verified
	// endpoint is an unconfirmed read, not a verified missing endpoint.
	if !m.stillBound(ctx, isolated, binding) {
		return Endpoint{}, "", errMetadataUnverified
	}
	key, err := m.Source.SigningKey(isolated, binding, row.ID)
	if err != nil || key.Scope != binding || key.ID != row.ID || len(key.Key) > 1024 || strings.TrimSpace(key.Key) == "" ||
		!m.stillBound(ctx, isolated, binding) {
		return Endpoint{}, "", errMetadataUnverified
	}
	return row.Endpoint, key.Key, nil
}

// A lookup (including an absence) is only usable while the original binding
// is still current. The last check is not a lease or provider-write permit.
func (m ScopedMetadata) stillBound(parent, readCtx context.Context, binding MetadataScope) bool {
	if parent.Err() != nil {
		return false
	}
	current, err := m.binding(readCtx, binding.Organization)
	return err == nil && current == binding && parent.Err() == nil
}

func (m ScopedMetadata) binding(ctx context.Context, org uuid.UUID) (MetadataScope, error) {
	if org == uuid.Nil || m.Resolve == nil || m.Source == nil || ctx.Err() != nil {
		return MetadataScope{}, errMetadataUnverified
	}
	s, err := m.Resolve(ctx, org)
	if err != nil || ctx.Err() != nil || s.Organization != org || s.ProviderApp != org.String() || s.Generation == uuid.Nil {
		return MetadataScope{}, errMetadataUnverified
	}
	return s, nil
}

func validMetadataEndpoint(binding MetadataScope, row MetadataEndpoint, remaining *int) bool {
	if row.Scope != binding || !canonicalEndpointID(row.ID) ||
		(row.UID != "" && (!endpointID.MatchString(row.UID) || canonicalEndpointID(row.UID))) || !validWebhookURL(row.URL) ||
		!validMessageTime(row.CreatedAt) || !validMessageTime(row.UpdatedAt) || len(row.EventTypes) > 256 {
		return false
	}
	*remaining -= len(row.ID) + len(row.UID) + len(row.URL)
	for _, typ := range row.EventTypes {
		if len(typ) == 0 || len(typ) > 255 {
			return false
		}
		*remaining -= len(typ)
	}
	return *remaining >= 0
}
