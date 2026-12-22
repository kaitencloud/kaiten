package stripeapp

import (
	"context"
	"errors"
	"net/http"
	"sync/atomic"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/provider"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/outbox"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/uow"
	"github.com/kaitencloud/kaiten/api/internal/kaiten"
	"github.com/kaitencloud/kaiten/api/internal/modules/billing/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/billing/providerconnector"
	connectorsdb "github.com/kaitencloud/kaiten/api/internal/modules/connectors/infrastructure/db"
	connectorschema "github.com/kaitencloud/kaiten/api/internal/modules/connectors/schema"
	connectorsettings "github.com/kaitencloud/kaiten/api/internal/modules/connectors/settings"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
)

// NewConnector is the Stripe connector's OAuth connection on Core's database,
// Vault and the Core facade bound at startup (Bind). timeout bounds each call
// to Stripe and the wait for the refresh lock.
func NewConnector(cfg Config, pool *pgxpool.Pool, vaultBasePath string, timeout time.Duration) *Connector {
	if timeout <= 0 {
		timeout = defaultTimeout
	}
	uof := uow.NewUnitOfWork(pool)
	c := &Connector{
		cfg:         cfg,
		connections: &pgConnections{uof: uof, outbox: outbox.NewScopedRepository(uof), lockTimeout: timeout},
		settings:    vaultSettings{store: connectorsettings.NewStore(vaultBasePath)},
		vault:       &vaultTokens{basePath: vaultBasePath, connector: stripeConnector},
		api:         oauthAPI{base: cfg.apiBase(), client: &http.Client{Timeout: timeout}},
		now:         time.Now,
		random:      newRandom(),
	}
	bound := &facade{}
	c.core = func() core { return bound }
	c.bind = bound
	return c
}

// Bind gives the connection the Core facade, once at startup, before any
// request is served (server.Dependencies.BindEditionCore).
func (c *Connector) Bind(app *kaiten.Kaiten) { c.bind.app.Store(app) }

// facade is core over Core's connectors facade.
type facade struct{ app atomic.Pointer[kaiten.Kaiten] }

func (f *facade) connectors() kaiten.Connectors { return f.app.Load().Connectors() }

func (f *facade) CheckActivation(ctx context.Context, cl caller.OrganizationCaller, name string) error {
	return f.connectors().CheckActivation(ctx, cl, name)
}

func (f *facade) VerifyCredential(ctx context.Context, cl caller.OrganizationCaller, name string, settings any) error {
	return f.connectors().VerifyCredential(ctx, cl, name, settings)
}

func (f *facade) ActivateWithSettings(ctx context.Context, cl caller.OrganizationCaller, name string, settings map[string]any) error {
	_, err := f.connectors().ActivateWithSettings(ctx, cl, name, settings)
	return err
}

func (f *facade) GetState(ctx context.Context, cl caller.OrganizationCaller, name string) (*connectorschema.ConnectorState, error) {
	return f.connectors().GetState(ctx, cl, name)
}

// vaultSettings is the connectors' settings store, a missing one reading as
// empty.
type vaultSettings struct{ store *connectorsettings.Store }

func (v vaultSettings) Get(ctx context.Context, org uuid.UUID, connector string) (map[string]any, error) {
	stored, err := v.store.Get(ctx, org, connector)
	if errors.Is(err, connectorsettings.ErrNotFound) {
		return map[string]any{}, nil
	}
	return stored, err
}

func (v vaultSettings) Replace(ctx context.Context, org uuid.UUID, connector string, settings map[string]any) error {
	return v.store.Replace(ctx, org, connector, settings)
}

// Delete deletes the settings; Vault answers none deleted without an error.
func (v vaultSettings) Delete(ctx context.Context, org uuid.UUID, connector string) error {
	return v.store.Delete(ctx, org, connector)
}

// pgConnections is connections on Core's database: the tables the connectors
// module owns, and the outbox.
type pgConnections struct {
	uof    *uow.UnitOfWork
	outbox *outbox.ScopedRepository
	// lockTimeout bounds the wait for the refresh lock.
	lockTimeout time.Duration
}

func (p *pgConnections) q(ctx context.Context) *connectorsdb.Queries {
	return connectorsdb.New(p.uof.DBTX(ctx))
}

func timestamp(t time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: t, Valid: true, InfinityModifier: pgtype.Finite}
}

func (p *pgConnections) Transact(ctx context.Context, fn func(ctx context.Context) error) error {
	return p.uof.Transact(ctx, fn)
}

// LockRefresh takes the token store's refresh lock on the organization's
// connection, until the transaction ends (lockRefresh).
func (p *pgConnections) LockRefresh(ctx context.Context, org uuid.UUID, connector string) error {
	if !uow.InTransaction(ctx) {
		return errors.New("stripe app: the refresh lock is taken inside a transaction")
	}
	return lockRefresh(ctx, p.uof.DBTX(ctx), org, connector, p.lockTimeout)
}

func (p *pgConnections) CreateState(ctx context.Context, s authState, now time.Time) error {
	if err := p.q(ctx).DeleteExpiredConnectorAuthorizationStates(ctx, connectorsdb.DeleteExpiredConnectorAuthorizationStatesParams{
		OrganizationID: s.OrganizationID, Now: timestamp(now),
	}); err != nil {
		return err
	}
	return p.q(ctx).CreateConnectorAuthorizationState(ctx, connectorsdb.CreateConnectorAuthorizationStateParams{
		StateDigest: s.Digest, OrganizationID: s.OrganizationID, UserID: s.UserID, ConnectorName: s.Connector,
		Livemode: s.Livemode, ExpiresAt: timestamp(s.ExpiresAt), Now: timestamp(now),
	})
}

func (p *pgConnections) LockState(ctx context.Context, digest []byte) (authState, bool, error) {
	row, err := p.q(ctx).LockConnectorAuthorizationState(ctx, digest)
	if errors.Is(err, pgx.ErrNoRows) {
		return authState{}, false, nil
	}
	if err != nil {
		return authState{}, false, err
	}
	s := authState{
		Digest: row.StateDigest, OrganizationID: row.OrganizationID, UserID: row.UserID, Connector: row.ConnectorName,
		Livemode: row.Livemode, ExpiresAt: row.ExpiresAt.Time, UsedAt: nil,
	}
	if row.UsedAt.Valid {
		used := row.UsedAt.Time
		s.UsedAt = &used
	}
	return s, true, nil
}

func (p *pgConnections) SpendState(ctx context.Context, digest []byte, now time.Time) error {
	return p.q(ctx).SpendConnectorAuthorizationState(ctx, connectorsdb.SpendConnectorAuthorizationStateParams{
		StateDigest: digest, Now: timestamp(now),
	})
}

func (p *pgConnections) Record(ctx context.Context, org uuid.UUID, connector string) (oauthRecord, bool, error) {
	row, err := p.q(ctx).GetOrganizationConnectorOAuth(ctx, connectorsdb.GetOrganizationConnectorOAuthParams{
		OrganizationID: org, ConnectorName: connector,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return oauthRecord{}, false, nil
	}
	if err != nil {
		return oauthRecord{}, false, err
	}
	return oauthRecord{AccountID: row.ExternalAccountID, Livemode: row.Livemode, Lost: row.Status == "LOST"}, true, nil
}

func (p *pgConnections) OtherOrganizationOnAccount(ctx context.Context, org uuid.UUID, connector, accountID string, livemode bool) (bool, error) {
	return p.q(ctx).OtherOrganizationOnOAuthAccount(ctx, connectorsdb.OtherOrganizationOnOAuthAccountParams{
		ExternalAccountID: accountID, Livemode: livemode, ConnectorName: connector, OrganizationID: org,
	})
}

func (p *pgConnections) UpsertRecord(ctx context.Context, org uuid.UUID, connector, accountID string, livemode bool, userID uuid.UUID, now time.Time) error {
	return p.q(ctx).UpsertOrganizationConnectorOAuth(ctx, connectorsdb.UpsertOrganizationConnectorOAuthParams{
		OrganizationID: org, ConnectorName: connector, ExternalAccountID: accountID, Livemode: livemode,
		Now: timestamp(now), ConnectedBy: &userID,
	})
}

func (p *pgConnections) Activated(ctx context.Context, org uuid.UUID, connector string) (bool, error) {
	_, err := p.q(ctx).GetConnectorActivation(ctx, connectorsdb.GetConnectorActivationParams{
		OrganizationID: org, ConnectorName: connector,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}

func (p *pgConnections) AnnounceConnected(ctx context.Context, org uuid.UUID, connector string, livemode bool) error {
	kind := provider.ConnectionOAuth
	event := events.BillingProviderConnected
	return p.outbox.CreateOutboxEvent(ctx, outbox.NewOutboxMessage(org, event.Name, event.Type, providerconnector.Connection{
		ProviderKind: string(provider.KindStripe), ConnectorName: connector, Livemode: livemode, ConnectionKind: &kind,
	}, nil))
}
