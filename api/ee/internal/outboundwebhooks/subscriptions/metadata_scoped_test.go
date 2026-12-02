package subscriptions

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
)

type metadataSourceFixture struct {
	list   func(context.Context, MetadataScope, int) ([]MetadataEndpoint, bool, error)
	lookup func(context.Context, MetadataScope, string) (MetadataEndpoint, error)
	key    func(context.Context, MetadataScope, string) (MetadataKey, error)
}

func (s metadataSourceFixture) List(ctx context.Context, scope MetadataScope, limit int) ([]MetadataEndpoint, bool, error) {
	return s.list(ctx, scope, limit)
}

func (s metadataSourceFixture) Lookup(ctx context.Context, scope MetadataScope, id string) (MetadataEndpoint, error) {
	return s.lookup(ctx, scope, id)
}

func (s metadataSourceFixture) SigningKey(ctx context.Context, scope MetadataScope, id string) (MetadataKey, error) {
	return s.key(ctx, scope, id)
}

func metadataFixture() (context.Context, MetadataScope, MetadataEndpoint) {
	org := uuid.New()
	binding := MetadataScope{Organization: org, ProviderApp: org.String(), Generation: uuid.New()}
	row := MetadataEndpoint{Scope: binding, UID: "old-alias",
		Endpoint: Endpoint{ID: "ep_owned", URL: "https://receiver.invalid", CreatedAt: stamp, UpdatedAt: stamp,
			EventTypes: []string{"com.kaiten.license.v1.created"}}}
	return principal.ContextWithPrincipal(context.Background(), &principal.Principal{Token: "synthetic bearer"}), binding, row
}

func requireMetadataContext(t *testing.T, ctx context.Context) {
	t.Helper()
	_, hasPrincipal := principal.FromContext(ctx)
	require.False(t, hasPrincipal)
	_, bounded := ctx.Deadline()
	require.True(t, bounded)
}

func TestScopedMetadataListRefusesUnverifiablePartialResults(t *testing.T) {
	for _, tc := range []struct {
		name       string
		changeRows func(MetadataEndpoint) []MetadataEndpoint
		incomplete bool
		remap      bool
		listErr    error
		want       error
	}{
		{name: "owned projection"},
		{name: "remap after inventory", remap: true, want: errMetadataUnverified},
		{name: "remap invalidates absence", remap: true, changeRows: func(MetadataEndpoint) []MetadataEndpoint { return nil }, listErr: ErrNotFound, want: errMetadataUnverified},
		{name: "definitely missing bound app", changeRows: func(MetadataEndpoint) []MetadataEndpoint { return nil }, listErr: ErrNotFound, want: ErrNotFound},
		{name: "transport error with 404 text", listErr: errors.New("provider 404 private details"), want: errMetadataUnverified},
		{name: "contradictory absence", listErr: ErrNotFound, want: errMetadataUnverified},
		{name: "truncated page", incomplete: true, want: errMetadataUnverified},
		{name: "wrong app generation", changeRows: func(row MetadataEndpoint) []MetadataEndpoint {
			row.Scope.Generation = uuid.New()
			return []MetadataEndpoint{row}
		}, want: errMetadataUnverified},
		{name: "aggregate text limit", changeRows: func(row MetadataEndpoint) []MetadataEndpoint {
			row.EventTypes = make([]string, 256)
			for i := range row.EventTypes {
				row.EventTypes[i] = strings.Repeat("e", 255)
			}
			many := make([]MetadataEndpoint, 5)
			for i := range many {
				many[i] = row
				many[i].ID = "ep_" + uuid.NewString()
			}
			return many
		}, want: errMetadataUnverified},
		{name: "duplicate canonical endpoint", changeRows: func(row MetadataEndpoint) []MetadataEndpoint {
			return []MetadataEndpoint{row, row}
		}, want: errMetadataUnverified},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx, binding, row := metadataFixture()
			resolves := 0
			m := ScopedMetadata{
				Resolve: func(ctx context.Context, org uuid.UUID) (MetadataScope, error) {
					requireMetadataContext(t, ctx)
					require.Equal(t, binding.Organization, org)
					resolves++
					current := binding
					if tc.remap && resolves == 2 {
						current.Generation = uuid.New()
					}
					return current, nil
				},
				Source: metadataSourceFixture{list: func(ctx context.Context, got MetadataScope, limit int) ([]MetadataEndpoint, bool, error) {
					requireMetadataContext(t, ctx)
					require.Equal(t, binding, got)
					require.Equal(t, maxMetadataEndpoints, limit)
					rows := []MetadataEndpoint{row}
					if tc.changeRows != nil {
						rows = tc.changeRows(row)
					}
					return rows, !tc.incomplete, tc.listErr
				}},
			}
			got, err := m.ListEndpoints(ctx, binding.Organization)
			require.ErrorIs(t, err, tc.want)
			if tc.want != nil {
				require.Nil(t, got)
			} else {
				require.Equal(t, []Endpoint{row.Endpoint}, got)
				got[0].EventTypes[0] = "edited projection"
				require.NotEqual(t, got[0].EventTypes, row.EventTypes)
			}
		})
	}
}

func TestScopedMetadataSigningKeyUsesOnlyVerifiedCanonicalEndpoint(t *testing.T) {
	for _, tc := range []struct {
		name                      string
		wrongBinding, wrongAlias  bool
		remapAt                   int
		lookupErr, keyErr         error
		changeKey                 func(*MetadataKey)
		want                      error
		lookupCalls, signingCalls int
	}{
		{name: "canonical not alias", lookupCalls: 1, signingCalls: 1},
		{name: "untrusted application", wrongBinding: true, want: errMetadataUnverified},
		{name: "alias not owned", wrongAlias: true, want: errMetadataUnverified, lookupCalls: 1},
		{name: "mapping changed before the key read", remapAt: 2, want: errMetadataUnverified, lookupCalls: 1},
		{name: "mapping changed during the key read", remapAt: 3, want: errMetadataUnverified, lookupCalls: 1, signingCalls: 1},
		{name: "mapping changed before absence", remapAt: 2, lookupErr: ErrNotFound, want: errMetadataUnverified, lookupCalls: 1},
		{name: "known endpoint absence", lookupErr: ErrNotFound, want: ErrNotFound, lookupCalls: 1},
		{name: "key missing after verified endpoint lookup", keyErr: ErrNotFound, want: errMetadataUnverified, lookupCalls: 1, signingCalls: 1},
		{name: "key for different endpoint", changeKey: func(k *MetadataKey) { k.ID = "ep_other" }, want: errMetadataUnverified, lookupCalls: 1, signingCalls: 1},
		{name: "key for different tenant", changeKey: func(k *MetadataKey) { k.Scope.Organization = uuid.New() }, want: errMetadataUnverified, lookupCalls: 1, signingCalls: 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx, binding, row := metadataFixture()
			resolves, lookups, keys := 0, 0, 0
			m := ScopedMetadata{
				Resolve: func(ctx context.Context, org uuid.UUID) (MetadataScope, error) {
					requireMetadataContext(t, ctx)
					require.Equal(t, binding.Organization, org)
					resolves++
					got := binding
					if tc.wrongBinding {
						got.ProviderApp = "another-app"
					}
					if tc.remapAt == resolves {
						got.Generation = uuid.New()
					}
					return got, nil
				},
				Source: metadataSourceFixture{
					lookup: func(ctx context.Context, scope MetadataScope, id string) (MetadataEndpoint, error) {
						lookups++
						requireMetadataContext(t, ctx)
						require.Equal(t, binding, scope)
						require.Equal(t, row.UID, id)
						if tc.lookupErr != nil {
							return MetadataEndpoint{}, tc.lookupErr
						}
						got := row
						if tc.wrongAlias {
							got.UID = "other"
						}
						return got, nil
					},
					key: func(ctx context.Context, scope MetadataScope, id string) (MetadataKey, error) {
						keys++
						requireMetadataContext(t, ctx)
						require.Equal(t, binding, scope)
						require.Equal(t, row.ID, id)
						key := MetadataKey{Scope: binding, ID: row.ID, Key: "synthetic signing key"}
						if tc.changeKey != nil {
							tc.changeKey(&key)
						}
						return key, tc.keyErr
					},
				},
			}
			ep, key, err := m.GetEndpointWithSecret(ctx, binding.Organization, row.UID)
			require.ErrorIs(t, err, tc.want)
			require.Equal(t, tc.lookupCalls, lookups)
			require.Equal(t, tc.signingCalls, keys)
			if tc.want != nil {
				require.Empty(t, key)
				require.Empty(t, ep)
			} else {
				require.Equal(t, row.Endpoint, ep)
				require.Equal(t, "synthetic signing key", key)
			}
		})
	}
}
