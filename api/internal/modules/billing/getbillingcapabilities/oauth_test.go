package getbillingcapabilities

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/gate"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/provider"
	"github.com/kaitencloud/kaiten/api/internal/modules/billing/access"
	"github.com/kaitencloud/kaiten/api/internal/platform/currentuser"
)

// stripeOnly is a registry with Stripe, offered through OAuth in both modes,
// that resolves as told.
type stripeOnly struct {
	resolve func() (*provider.Connection, error)
}

func (stripeOnly) Kinds() []provider.Kind { return []provider.Kind{provider.KindStripe} }

func (stripeOnly) Capabilities(provider.Kind) (provider.Capabilities, bool) {
	return provider.Capabilities{PushesInvoices: true, OAuth: provider.OAuthModes{Live: true, Test: true}}, true
}

func (r stripeOnly) Resolve(context.Context, uuid.UUID, provider.Kind) (*provider.Connection, error) {
	return r.resolve()
}

func (stripeOnly) Availability(context.Context, uuid.UUID, provider.Kind) (provider.Availability, error) {
	return provider.Availability{Available: true}, nil
}

func stripeEntry(t *testing.T, resolve func() (*provider.Connection, error)) BillingProvider {
	t.Helper()
	m := member{currentuser.User{ID: uuid.New(), OrganizationID: uuid.New()}}
	u := NewUseCase(access.Deps{
		UserProvider: m, Gate: gate.New(true, &licensing{vouchers: true}), Usage: history{}, Providers: stripeOnly{resolve: resolve},
	}, 0)
	got, err := u.Execute(t.Context())
	require.NoError(t, err)
	require.Len(t, got.Providers, 1)
	return got.Providers[0]
}

func TestCapabilitiesReportTheConnectionKind(t *testing.T) {
	t.Run("an OAUTH connection", func(t *testing.T) {
		entry := stripeEntry(t, func() (*provider.Connection, error) {
			return &provider.Connection{Livemode: true, ConnectionKind: provider.ConnectionOAuth}, nil
		})
		require.True(t, entry.Connected)
		require.Equal(t, provider.ConnectionOAuth, *entry.ConnectionKind)
		require.False(t, entry.ConnectionLost)
		require.Equal(t, &ProviderOAuth{Live: true, Test: true}, entry.OAuth)
	})

	t.Run("a lost one", func(t *testing.T) {
		entry := stripeEntry(t, func() (*provider.Connection, error) { return nil, provider.ErrConnectionLost })
		require.False(t, entry.Connected)
		require.True(t, entry.ConnectionLost)
		require.Equal(t, provider.ConnectionOAuth, *entry.ConnectionKind)
		require.Nil(t, entry.Livemode)
	})

	t.Run("none", func(t *testing.T) {
		entry := stripeEntry(t, func() (*provider.Connection, error) { return nil, provider.ErrNotConnected })
		require.False(t, entry.Connected)
		require.False(t, entry.ConnectionLost)
		require.Nil(t, entry.ConnectionKind)
		require.Equal(t, &ProviderOAuth{Live: true, Test: true}, entry.OAuth, "the offer is the deployment's, connected or not")
		encoded, err := json.Marshal(entry)
		require.NoError(t, err)
		require.NotContains(t, string(encoded), "connectionKind")
		require.NotContains(t, string(encoded), "connectionLost", "absent rather than false: an older client's fixtures stay valid")
	})
}

// Community offers no OAuth: the member is absent.
func TestCapabilitiesWithoutOAuthOmitTheOffer(t *testing.T) {
	m := member{currentuser.User{ID: uuid.New(), OrganizationID: uuid.New()}}
	u := NewUseCase(access.Deps{
		UserProvider: m, Gate: gate.New(true, &licensing{vouchers: true}), Usage: history{},
		Providers: noOAuth{stripeOnly{resolve: func() (*provider.Connection, error) {
			return &provider.Connection{ConnectionKind: provider.ConnectionKey}, nil
		}}},
	}, 0)
	got, err := u.Execute(t.Context())
	require.NoError(t, err)
	require.Nil(t, got.Providers[0].OAuth)
	require.Equal(t, provider.ConnectionKey, *got.Providers[0].ConnectionKind)
}

type noOAuth struct{ stripeOnly }

func (noOAuth) Capabilities(provider.Kind) (provider.Capabilities, bool) {
	return provider.Capabilities{PushesInvoices: true}, true
}
