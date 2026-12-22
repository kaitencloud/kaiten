package stripeapp

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/provider"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/outbox"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/uow"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/vault"
	"github.com/kaitencloud/kaiten/api/internal/modules/billing/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/billing/providerconnector"
	connectorsdb "github.com/kaitencloud/kaiten/api/internal/modules/connectors/infrastructure/db"
	connectorstripe "github.com/kaitencloud/kaiten/api/internal/modules/connectors/stripe"
)

// NewTokens is the token store of the Stripe connector's OAuth connections,
// on Core's database and the connectors' Vault base path. timeout bounds the
// wait for the refresh lock, each call to Stripe, and the save of a pair
// Stripe issued.
func NewTokens(cfg Config, pool *pgxpool.Pool, vaultBasePath string, timeout time.Duration) *Tokens {
	if timeout <= 0 {
		timeout = defaultTimeout
	}
	uof := uow.NewUnitOfWork(pool)
	return &Tokens{
		cfg:     cfg,
		ledger:  &pgLedger{uof: uof, outbox: outbox.NewScopedRepository(uof), connector: stripeConnector, lockTimeout: timeout},
		vault:   &vaultTokens{basePath: vaultBasePath, connector: stripeConnector},
		api:     oauthAPI{base: cfg.apiBase(), client: &http.Client{Timeout: timeout}},
		now:     time.Now,
		sleep:   time.Sleep,
		timeout: timeout,
	}
}

// defaultTimeout is the timeout when none is configured.
const defaultTimeout = 30 * time.Second

// stripeConnector is the connector whose connections the app makes.
const stripeConnector = connectorstripe.Name

// errLockTimeout is a refresh lock not obtained in time: another replica is
// refreshing, or the database is slow. No verdict on the connection.
var errLockTimeout = errors.New("stripe app: the refresh lock was not obtained in time")

// pgLedger is the ledger on Core's database: the record in
// organization_connector_oauth, owned by the connectors module.
type pgLedger struct {
	uof         *uow.UnitOfWork
	outbox      *outbox.ScopedRepository
	connector   string
	lockTimeout time.Duration
}

func (l *pgLedger) queries(ctx context.Context) *connectorsdb.Queries {
	return connectorsdb.New(l.uof.DBTX(ctx))
}

func (l *pgLedger) Record(ctx context.Context, organizationID uuid.UUID) (record, bool, error) {
	row, err := l.queries(ctx).GetOrganizationConnectorOAuth(ctx, connectorsdb.GetOrganizationConnectorOAuthParams{
		OrganizationID: organizationID, ConnectorName: l.connector,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return record{}, false, nil
	}
	if err != nil {
		return record{}, false, err
	}
	return record{Livemode: row.Livemode, Lost: row.Status == "LOST"}, true, nil
}

// Locked holds a transaction-scoped advisory lock on (organization,
// connector) for fn, waiting at most the lock timeout.
func (l *pgLedger) Locked(ctx context.Context, organizationID uuid.UUID, fn func(ctx context.Context) error) error {
	err := l.uof.Transact(ctx, func(ctx context.Context) error {
		if err := lockRefresh(ctx, l.uof.DBTX(ctx), organizationID, l.connector, l.lockTimeout); err != nil {
			return err
		}
		return fn(ctx)
	})
	if isLockTimeout(err) {
		return errLockTimeout
	}
	return err
}

// lockRefresh takes the refresh lock of an organization's connection to a
// connector in tx, held until the transaction ends, waiting at most timeout:
// errLockTimeout past it, which aborts the transaction. The refresh and the
// exchange both take it, so neither writes a pair over the other's. The
// transaction's lock_timeout is put back once the lock is held.
func lockRefresh(ctx context.Context, tx uow.DBTX, organizationID uuid.UUID, connector string, timeout time.Duration) error {
	var previous string
	if err := tx.QueryRow(ctx, `SELECT current_setting('lock_timeout')`).Scan(&previous); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `SELECT set_config('lock_timeout', $1, true)`, fmt.Sprintf("%dms", timeout.Milliseconds())); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, organizationID.String()+":"+connector+":oauth")
	if isLockTimeout(err) {
		return errLockTimeout
	}
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `SELECT set_config('lock_timeout', $1, true)`, previous)
	return err
}

// isLockTimeout is PostgreSQL's lock_not_available.
func isLockTimeout(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "55P03"
}

// MarkLost writes LOST and, when this call made the transition, the
// connection_lost event, in the transaction Locked runs.
func (l *pgLedger) MarkLost(ctx context.Context, organizationID uuid.UUID, reason string) error {
	livemode, err := l.queries(ctx).MarkOrganizationConnectorOAuthLost(ctx, connectorsdb.MarkOrganizationConnectorOAuthLostParams{
		Now: pgtype.Timestamptz{Time: time.Now(), Valid: true, InfinityModifier: pgtype.Finite}, Reason: &reason,
		OrganizationID: organizationID, ConnectorName: l.connector,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil // already lost, or no record: announced before, or nothing to announce
	}
	if err != nil {
		return err
	}
	event := events.BillingProviderConnectionLost
	return l.outbox.CreateOutboxEvent(ctx, outbox.NewOutboxMessage(organizationID, event.Name, event.Type, providerconnector.ConnectionLost{
		ProviderKind: string(provider.KindStripe), ConnectorName: l.connector, Livemode: livemode,
		ConnectionKind: provider.ConnectionOAuth, Reason: reason,
	}, nil))
}

// Delete deletes the record, in the transaction Locked runs.
func (l *pgLedger) Delete(ctx context.Context, organizationID uuid.UUID) error {
	return l.queries(ctx).DeleteOrganizationConnectorOAuth(ctx, connectorsdb.DeleteOrganizationConnectorOAuthParams{
		OrganizationID: organizationID, ConnectorName: l.connector,
	})
}

// DeleteLost deletes the record when it is LOST, in a statement of its own.
// Against an exchange holding the lock, the deletion waits for its row and
// reads it again once committed: ACTIVE then, it is kept.
func (l *pgLedger) DeleteLost(ctx context.Context, organizationID uuid.UUID) error {
	return l.queries(ctx).DeleteLostOrganizationConnectorOAuth(ctx, connectorsdb.DeleteLostOrganizationConnectorOAuthParams{
		OrganizationID: organizationID, ConnectorName: l.connector,
	})
}

// vaultTokens keeps the token set at <base>/<org>/<connector>/oauth, beside
// the connector's settings and never inside them: a settings write rewrites
// the settings, and would put back a refresh token Stripe already killed.
type vaultTokens struct {
	basePath  string
	connector string
}

const (
	vaultAccessToken  = "accessToken"
	vaultRefreshToken = "refreshToken"
	vaultExpiresAt    = "accessTokenExpiresAt"
)

func (v *vaultTokens) client(organizationID uuid.UUID) (*vault.Client, error) {
	return vault.NewClientForPath(fmt.Sprintf("%s/%s/%s/oauth", strings.TrimRight(v.basePath, "/"), organizationID, v.connector))
}

func (v *vaultTokens) Read(ctx context.Context, organizationID uuid.UUID) (tokenSet, bool, error) {
	c, err := v.client(organizationID)
	if err != nil {
		return tokenSet{}, false, err
	}
	data, err := c.ReadSecretAny(ctx)
	if err != nil {
		return tokenSet{}, false, err
	}
	refresh, _ := data[vaultRefreshToken].(string)
	if refresh == "" {
		return tokenSet{}, false, nil
	}
	set := tokenSet{RefreshToken: refresh}
	set.AccessToken, _ = data[vaultAccessToken].(string)
	if raw, _ := data[vaultExpiresAt].(string); raw != "" {
		// An unreadable expiry reads as expired: the next call refreshes.
		set.AccessTokenExpiresAt, _ = time.Parse(time.RFC3339Nano, raw)
	}
	return set, true, nil
}

func (v *vaultTokens) Write(ctx context.Context, organizationID uuid.UUID, set tokenSet) error {
	c, err := v.client(organizationID)
	if err != nil {
		return err
	}
	return c.ReplaceSecretAny(ctx, map[string]any{
		vaultAccessToken: set.AccessToken, vaultRefreshToken: set.RefreshToken,
		vaultExpiresAt: set.AccessTokenExpiresAt.UTC().Format(time.RFC3339Nano),
	})
}

func (v *vaultTokens) Delete(ctx context.Context, organizationID uuid.UUID) error {
	c, err := v.client(organizationID)
	if err != nil {
		return err
	}
	return c.DeleteSecret(ctx)
}
