// Package activateconnector turns a registered connector on for one organization.
//
// The questions it asks, in this order, are the states the frontend has to be able
// to distinguish -- and asking them in this order is what keeps the answers from
// leaking into each other:
//
//  1. Is the connector registered at all? If not, 404: there is nothing to activate,
//     and the organization's license is irrelevant.
//  2. Does this organization's license grant it? If not, 403.
//  3. Can this deployment store its settings at all (Vault)? If not, 422.
//  4. Is there room for one more active connector on its license? If not, 409.
//  5. Then activate, idempotently, and run the connector's Activated hook in the
//     same transaction when this was the first activation.
package activateconnector

import (
	"context"
	"errors"
	"fmt"
	"log/slog"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/connectorhooks"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/dogfooding"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/services"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/uow"
	"github.com/kaitencloud/kaiten/api/internal/modules/connectors/activation"
	"github.com/kaitencloud/kaiten/api/internal/modules/connectors/common"
	"github.com/kaitencloud/kaiten/api/internal/modules/connectors/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/connectors/registry"
	"github.com/kaitencloud/kaiten/api/internal/modules/connectors/schema"
	connectorsettings "github.com/kaitencloud/kaiten/api/internal/modules/connectors/settings"
	"github.com/kaitencloud/kaiten/api/internal/platform/currentuser"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// Deps lists exactly what this handler needs, instead of the full
// services.Container.
type Deps struct {
	UserProvider currentuser.Provider
	Queries      *db.Queries
	Entitlements services.ConnectorEntitlements
	// Uof runs the activation and the connector's Activated hook in one
	// transaction; Queries must be bound to its ambient handle. Nil runs
	// them without one (unit tests).
	Uof *uow.UnitOfWork
	// Hooks are the connectors' own lifecycle rules; nil has none.
	Hooks connectorhooks.Registry
	// ConnectorsVaultBasePath locates the stored settings an explicit
	// activation hands the Activated hook.
	ConnectorsVaultBasePath string
	// StockReporter sets the connectors entitlement to the number of active
	// connectors. Nil sets nothing (self-hosted, unit tests).
	StockReporter services.StockReporter
}

// EntitlementLimitReachedCode is the error code an activation answers with when
// the organization already has every active connector its licence allows. Named
// like every other limit code, <Operation>.EntitlementLimitReached.
const EntitlementLimitReachedCode = "ActivateConnector.EntitlementLimitReached"

type UseCase struct {
	deps         Deps
	registry     registry.Reader
	activations  activation.Repository
	entitlements services.ConnectorEntitlements
	store        *connectorsettings.Store
}

func NewUseCase(deps Deps) *UseCase {
	return &UseCase{
		deps:         deps,
		registry:     registry.NewQueryRepository(deps.Queries),
		activations:  activation.NewQueryRepository(deps.Queries),
		entitlements: services.ConnectorEntitlementsOrAlways(deps.Entitlements),
		store:        connectorsettings.NewStore(deps.ConnectorsVaultBasePath),
	}
}

// Execute activates the connector for the caller's organization. The
// connector's Activated hook receives the settings already stored, if any.
func (h *UseCase) Execute(ctx context.Context, connectorName string) (*schema.ConnectorActivation, error) {
	return h.execute(ctx, connectorName, nil, false)
}

// Check answers what Execute would refuse before it counts (not registered,
// not entitled, no Vault) without activating or writing anything, for a
// caller that must do work of its own between deciding and activating, and
// that activating then refuses at the limit (updatesettings).
func (h *UseCase) Check(ctx context.Context, connectorName string) error {
	_, _, err := h.check(ctx, connectorName)
	return err
}

// CheckWithLimit is Check, and whether the organization has room for one
// more active connector: for a caller that sends the organization elsewhere
// before it activates (an OAuth connection, sent to its provider), and must
// not send it there to be refused on its return.
//
// The limit is the licensing authority's verdict, which only setting the
// counter asks for: CheckWithLimit sets it to the count once this connector
// is active, as Execute does, then back to what is active now. A connector
// already active is neither counted nor refused, and writes nothing.
func (h *UseCase) CheckWithLimit(ctx context.Context, connectorName string) error {
	organizationID, normalizedName, err := h.check(ctx, connectorName)
	if err != nil {
		return err
	}
	held, counted, err := h.enforceLimit(ctx, organizationID, normalizedName)
	if err != nil {
		return err
	}
	if counted {
		// Nothing was activated: the counter goes back to what is active now,
		// as after a failed activation.
		h.setCounterBack(ctx, organizationID, held)
	}
	return nil
}

// setCounterBack sets the active-connector counter to what is active now,
// once a counted activation did not happen. A count that fails is logged, and
// the counter goes back to held, the count read before it was set: never left
// one too high until the next change.
func (h *UseCase) setCounterBack(ctx context.Context, organizationID uuid.UUID, held int64) {
	now, err := h.activations.Count(ctx, organizationID)
	if err != nil {
		slog.WarnContext(ctx, "active connectors could not be counted again: the counter goes back to the count read before",
			"organization_id", organizationID, "count", held, "error", err)
		now = held
	}
	dogfooding.SyncStock(ctx, h.deps.StockReporter, organizationID, dogfooding.ConnectorEntitlementSlug, now)
}

// check is Check, with the organization and the normalized connector name.
func (h *UseCase) check(ctx context.Context, connectorName string) (uuid.UUID, string, error) {
	user, err := h.deps.UserProvider.GetUser(ctx)
	if err != nil {
		return uuid.Nil, "", err
	}
	normalizedName, err := common.ValidateConnectorName(connectorName, "ActivateConnector.InvalidConnectorName")
	if err != nil {
		return uuid.Nil, "", err
	}
	connector, err := h.lookup(ctx, normalizedName)
	if err != nil {
		return uuid.Nil, "", err
	}
	if err := h.requireEntitlement(ctx, user.OrganizationID, connector); err != nil {
		return uuid.Nil, "", err
	}
	if err := common.RequireVault("ActivateConnector", connector.SettingsSchema); err != nil {
		return uuid.Nil, "", err
	}
	return user.OrganizationID, normalizedName, nil
}

// ExecuteWithSettings is Execute for a caller about to store settings
// (updatesettings): the Activated hook receives those rather than the stored
// ones, which are about to be replaced.
func (h *UseCase) ExecuteWithSettings(ctx context.Context, connectorName string, settings map[string]any) (*schema.ConnectorActivation, error) {
	return h.execute(ctx, connectorName, settings, true)
}

func (h *UseCase) execute(ctx context.Context, connectorName string, settings map[string]any, settingsGiven bool) (*schema.ConnectorActivation, error) {
	user, err := h.deps.UserProvider.GetUser(ctx)
	if err != nil {
		return nil, err
	}

	normalizedName, err := common.ValidateConnectorName(connectorName, "ActivateConnector.InvalidConnectorName")
	if err != nil {
		return nil, err
	}

	connector, err := h.lookup(ctx, normalizedName)
	if err != nil {
		return nil, err
	}

	if err := h.requireEntitlement(ctx, user.OrganizationID, connector); err != nil {
		return nil, err
	}

	if err := common.RequireVault("ActivateConnector", connector.SettingsSchema); err != nil {
		return nil, err
	}

	held, counted, err := h.enforceLimit(ctx, user.OrganizationID, normalizedName)
	if err != nil {
		return nil, err
	}

	connectorHooks := h.deps.Hooks.For(normalizedName)
	if !settingsGiven && h.deps.Hooks.Has(normalizedName) {
		// Read outside the transaction: Vault is not the database.
		stored, err := h.store.Get(ctx, user.OrganizationID, normalizedName)
		if err != nil && !errors.Is(err, connectorsettings.ErrNotFound) {
			return nil, err
		}
		settings = stored
	}

	var activated *activation.Activation
	err = h.transact(ctx, func(ctx context.Context) error {
		if counted && h.deps.Queries != nil {
			if err := h.deps.Queries.LockConnectorActivations(ctx, user.OrganizationID); err != nil {
				return fmt.Errorf("lock the organization's connector activations: %w", err)
			}
		}
		var inserted bool
		var err error
		activated, inserted, err = h.activations.Activate(ctx, user.OrganizationID, normalizedName)
		if err != nil {
			return kaitenerrors.Internal(
				"ActivateConnector.ActivationFailed",
				"Failed to persist connector activation",
			)
		}
		if !inserted {
			return nil
		}
		if counted {
			if err := h.recheckLimit(ctx, user.OrganizationID, held+1); err != nil {
				return err
			}
		}
		return connectorHooks.Activated(ctx, user.OrganizationID, settings)
	})
	if err != nil {
		if counted {
			// The counter was set for an activation that did not happen: set it
			// to what is active now, which a concurrent activation may have changed.
			h.setCounterBack(ctx, user.OrganizationID, held)
		}
		return nil, err
	}

	return &schema.ConnectorActivation{
		ConnectorName: activated.ConnectorName,
		ActivatedAt:   activated.ActivatedAt,
	}, nil
}

// enforceLimit sets the connectors entitlement to the number of connectors the
// organization will have active once this one is, and refuses the activation when
// that is beyond its license. Set rather than incremented: the count read here is
// the truth, so connectors activated before the entitlement existed are counted.
//
// Activating a connector already active changes nothing, so it is neither counted
// nor refused. counted reports whether the counter was set, and held is the count
// before this activation, which a failed activation sets it back to.
func (h *UseCase) enforceLimit(
	ctx context.Context, organizationID uuid.UUID, connectorName string,
) (held int64, counted bool, err error) {
	_, err = h.activations.Get(ctx, organizationID, connectorName)
	switch {
	case err == nil:
		return 0, false, nil
	case !errors.Is(err, activation.ErrNotFound):
		return 0, false, fmt.Errorf("read connector activation: %w", err)
	}

	held, err = h.activations.Count(ctx, organizationID)
	if err != nil {
		return 0, false, fmt.Errorf("count active connectors: %w", err)
	}

	if err := dogfooding.EnforceStockLimit(ctx, h.deps.StockReporter, organizationID,
		dogfooding.ConnectorEntitlementSlug, held+1,
		EntitlementLimitReachedCode, "Active connector limit reached for this organization",
	); err != nil {
		return 0, false, err
	}

	return held, true, nil
}

// recheckLimit runs inside the activation's transaction, after its insert and
// under the organization's activation lock. Another activation committed between
// the count and this insert brings the organization past the count the licensing
// authority accepted: that count is checked again, and a refusal rolls this
// activation back. Rare, so the round trip inside the transaction is too.
func (h *UseCase) recheckLimit(ctx context.Context, organizationID uuid.UUID, allowed int64) error {
	reached, err := h.activations.Count(ctx, organizationID)
	if err != nil {
		return fmt.Errorf("count active connectors: %w", err)
	}
	if reached <= allowed {
		return nil
	}
	return dogfooding.EnforceStockLimit(ctx, h.deps.StockReporter, organizationID,
		dogfooding.ConnectorEntitlementSlug, reached,
		EntitlementLimitReachedCode, "Active connector limit reached for this organization",
	)
}

// requireEntitlement refuses an organization whose license does not grant the
// connector, and an organization whose license could not be read.
func (h *UseCase) requireEntitlement(
	ctx context.Context, organizationID uuid.UUID, connector *registry.Connector,
) error {
	if connector.EntitlementSlug == nil {
		return nil
	}

	entitled, err := h.entitlements.Entitled(ctx, organizationID, *connector.EntitlementSlug)
	if err != nil {
		slog.ErrorContext(ctx, "connector entitlement could not be verified, refusing the activation",
			"organization_id", organizationID,
			"connector_name", connector.Name,
			"entitlement_slug", *connector.EntitlementSlug,
			"error", err)

		return kaitenerrors.Unavailable(
			"ActivateConnector.EntitlementVerificationUnavailable",
			"Connector entitlement could not be verified. Please retry.",
		)
	}

	if !entitled {
		return kaitenerrors.Forbidden(
			"ActivateConnector.NotEntitled",
			fmt.Sprintf("This organization's licence does not include connector %q", connector.Name),
		)
	}

	return nil
}

func (h *UseCase) transact(ctx context.Context, fn func(ctx context.Context) error) error {
	if h.deps.Uof == nil {
		return fn(ctx)
	}
	return h.deps.Uof.Transact(ctx, fn)
}

func (h *UseCase) lookup(ctx context.Context, normalizedName string) (*registry.Connector, error) {
	connector, err := h.registry.Get(ctx, normalizedName)
	if err != nil {
		if errors.Is(err, registry.ErrNotFound) {
			return nil, kaitenerrors.NotFound(
				"ActivateConnector.NotRegistered",
				fmt.Sprintf("Connector %q is not registered in this deployment", normalizedName),
			)
		}
		return nil, err
	}
	return connector, nil
}
