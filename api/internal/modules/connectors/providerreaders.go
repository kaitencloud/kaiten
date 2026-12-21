package connectors

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/services"
	"github.com/kaitencloud/kaiten/api/internal/modules/connectors/activation"
	"github.com/kaitencloud/kaiten/api/internal/modules/connectors/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/connectors/settings"
)

// ActivationReader answers whether an organization activated a connector, for
// whatever another module resolves from one (a payment provider). Reading the
// activation is this module's to do, so it is exposed here rather than reached
// through its repository.
type ActivationReader struct {
	checker *activation.Checker
}

// NewActivationReader reads activations through svc's ambient handle, so it
// joins the transaction its caller runs in.
func NewActivationReader(svc services.Container) *ActivationReader {
	return &ActivationReader{checker: activation.NewChecker(activation.NewQueryRepository(db.New(svc.Uof.Ambient())))}
}

// IsActive reports whether the organization activated the connector.
func (r *ActivationReader) IsActive(ctx context.Context, organizationID uuid.UUID, connectorName string) (bool, error) {
	return r.checker.Activated(ctx, organizationID, connectorName)
}

// SettingsReader reads a connector's stored settings unredacted, for the
// connector's own code in another module (a payment provider needs its key,
// as the Attio consumer does). The wire still redacts them.
type SettingsReader struct {
	store *settings.Store
}

// NewSettingsReader reads from the deployment's connector settings store.
func NewSettingsReader(svc services.Container) *SettingsReader {
	return &SettingsReader{store: settings.NewStore(svc.Config.Connectors.VaultBasePath)}
}

// Get answers the stored settings, or nil and no error when there are none.
func (r *SettingsReader) Get(ctx context.Context, organizationID uuid.UUID, connectorName string) (map[string]any, error) {
	stored, err := r.store.Get(ctx, organizationID, connectorName)
	if errors.Is(err, settings.ErrNotFound) {
		return nil, nil
	}
	return stored, err
}

// OAuthConnection is the record of an organization's OAuth connection to a
// connector (CR-003): the provider account, its mode, and whether it is lost.
type OAuthConnection struct {
	AccountID   string
	Livemode    bool
	Lost        bool
	LostAt      *time.Time
	LostReason  *string
	ConnectedAt time.Time
}

// OAuthConnectionReader reads OAuth connection records, for the module that
// resolves a connection from one (a payment provider). The connectors module
// owns the table; the Cloud edition writes it.
type OAuthConnectionReader struct {
	queries *db.Queries
}

// NewOAuthConnectionReader reads through svc's ambient handle, so it joins
// the transaction its caller runs in.
func NewOAuthConnectionReader(svc services.Container) *OAuthConnectionReader {
	return &OAuthConnectionReader{queries: db.New(svc.Uof.Ambient())}
}

// OAuthConnection answers the organization's record for the connector;
// found is false when there is none.
func (r *OAuthConnectionReader) OAuthConnection(ctx context.Context, organizationID uuid.UUID, connectorName string) (OAuthConnection, bool, error) {
	row, err := r.queries.GetOrganizationConnectorOAuth(ctx, db.GetOrganizationConnectorOAuthParams{
		OrganizationID: organizationID, ConnectorName: connectorName,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return OAuthConnection{}, false, nil
	}
	if err != nil {
		return OAuthConnection{}, false, err
	}
	return OAuthConnectionFromRow(row), true, nil
}

// OAuthConnectionFromRow is a stored record as the module answers it.
func OAuthConnectionFromRow(row db.GetOrganizationConnectorOAuthRow) OAuthConnection {
	record := OAuthConnection{
		AccountID: row.ExternalAccountID, Livemode: row.Livemode, Lost: row.Status == "LOST",
		LostAt: nil, LostReason: row.LostReason, ConnectedAt: row.ConnectedAt.Time,
	}
	if row.LostAt.Valid {
		lostAt := row.LostAt.Time
		record.LostAt = &lostAt
	}
	return record
}
