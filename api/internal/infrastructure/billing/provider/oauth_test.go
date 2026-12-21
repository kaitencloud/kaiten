package provider_test

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/provider"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/provider/noop"
)

// records is an OAuthConnectionReader over a map, counting its reads.
type records struct {
	byOrg map[uuid.UUID]provider.OAuthConnection
	reads int
	err   error
}

func (r *records) OAuthConnection(_ context.Context, org uuid.UUID, _ string) (provider.OAuthConnection, bool, error) {
	r.reads++
	record, found := r.byOrg[org]
	return record, found, r.err
}

// kindBinding parses {"key": …} as a KEY connection and {"account": …} as an
// OAUTH one, as the Stripe connector's settings do.
func kindBinding() provider.ConnectorBinding {
	b := binding()
	b.Parse = func(stored map[string]any) (provider.ParsedSettings, error) {
		if key, _ := stored["key"].(string); key != "" {
			return provider.ParsedSettings{Settings: key, ConnectionKind: provider.ConnectionKey}, nil
		}
		if account, _ := stored["account"].(string); account != "" {
			return provider.ParsedSettings{Settings: account, Livemode: true, ConnectionKind: provider.ConnectionOAuth}, nil
		}
		return provider.ParsedSettings{}, errors.New("nothing")
	}
	return b
}

func TestAnOAuthConnectionIsConnectedWhileItsRecordSaysSo(t *testing.T) {
	keyed, active, lost, unrecorded := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	reader := &records{byOrg: map[uuid.UUID]provider.OAuthConnection{
		active: {AccountID: "acct_1", Livemode: true, Lost: false},
		lost:   {AccountID: "acct_2", Livemode: true, Lost: true},
		keyed:  {AccountID: "acct_stale", Lost: true}, // a record left behind by a switch to a key
	}}
	registry := provider.NewStatic(noop.New())
	registry.RegisterConnector(kindBinding(), provider.ConnectorDeps{
		Activations: activations{keyed: true, active: true, lost: true, unrecorded: true},
		Settings: settingsStore{
			keyed: {"key": "rk_test_1"}, active: {"account": "acct_1"}, lost: {"account": "acct_2"}, unrecorded: {"account": "acct_3"},
		},
		Entitlements: entitlements{entitled: true}, VaultConfigured: func() bool { return true },
		OAuthConnections: reader,
	})
	ctx := context.Background()

	conn, err := registry.Resolve(ctx, active, provider.KindStripe)
	if err != nil || conn.ConnectionKind != provider.ConnectionOAuth {
		t.Fatalf("an active OAUTH connection is connected and says so: %+v, %v", conn, err)
	}

	for name, org := range map[string]uuid.UUID{"lost": lost, "without its record": unrecorded} {
		_, err := registry.Resolve(ctx, org, provider.KindStripe)
		if !errors.Is(err, provider.ErrConnectionLost) || !errors.Is(err, provider.ErrNotConnected) {
			t.Errorf("%s: got %v, want ErrConnectionLost, which is a way of not being connected", name, err)
		}
	}

	reads := reader.reads
	conn, err = registry.Resolve(ctx, keyed, provider.KindStripe)
	if err != nil || conn.ConnectionKind != provider.ConnectionKey {
		t.Fatalf("a KEY connection is connected whatever a stale record says: %+v, %v", conn, err)
	}
	if reader.reads != reads {
		t.Fatal("a KEY connection never reads the OAuth record")
	}
}

func TestAnOAuthConnectionWithoutARecordReader(t *testing.T) {
	org := uuid.New()
	registry := provider.NewStatic(noop.New())
	registry.RegisterConnector(kindBinding(), provider.ConnectorDeps{
		Activations: activations{org: true}, Settings: settingsStore{org: {"account": "acct_1"}},
		Entitlements: entitlements{entitled: true}, VaultConfigured: func() bool { return true },
	})

	_, err := registry.Resolve(context.Background(), org, provider.KindStripe)

	if !errors.Is(err, provider.ErrNotConnected) || errors.Is(err, provider.ErrConnectionLost) {
		t.Fatalf("not connected, without claiming a loss nothing recorded: %v", err)
	}
}

func TestAnOAuthRecordThatCannotBeReadIsAnError(t *testing.T) {
	org := uuid.New()
	failure := errors.New("database unavailable")
	registry := provider.NewStatic(noop.New())
	registry.RegisterConnector(kindBinding(), provider.ConnectorDeps{
		Activations: activations{org: true}, Settings: settingsStore{org: {"account": "acct_1"}},
		Entitlements: entitlements{entitled: true}, VaultConfigured: func() bool { return true },
		OAuthConnections: &records{err: failure},
	})

	_, err := registry.Resolve(context.Background(), org, provider.KindStripe)

	if !errors.Is(err, failure) || errors.Is(err, provider.ErrNotConnected) {
		t.Fatalf("a failed read is not a verdict on the connection: %v", err)
	}
}

func TestIsConnectionLost(t *testing.T) {
	for name, tc := range map[string]struct {
		err  error
		want bool
	}{
		"the registry's":           {provider.ErrConnectionLost, true},
		"the adapter's":            {&provider.Error{Class: provider.ClassNotConnected, Code: provider.CodeConnectionLost}, true},
		"credentials rejected":     {&provider.Error{Class: provider.ClassNotConnected, Code: "credentials_rejected"}, false},
		"not connected":            {provider.ErrNotConnected, false},
		"another class, same code": {&provider.Error{Class: provider.ClassUnavailable, Code: provider.CodeConnectionLost}, false},
		"none":                     {nil, false},
	} {
		if got := provider.IsConnectionLost(tc.err); got != tc.want {
			t.Errorf("%s: got %t", name, got)
		}
	}
}
