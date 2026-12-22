// Package forgetorganization deletes what an organization's connectors keep
// in Vault once the organization itself is deleted. The database deletes the
// organization's connector rows through its ON DELETE CASCADE; Vault is
// outside it, and the settings stored there can hold a provider's key.
//
// It is the connectors module's answer to the organization module's
// deleteorganization.SecretsForgetter port, and has no endpoint: nothing
// calls it except a deletion that has committed.
package forgetorganization

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/connectorhooks"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/vault"
	"github.com/kaitencloud/kaiten/api/internal/modules/connectors/infrastructure/db"
	connectorsettings "github.com/kaitencloud/kaiten/api/internal/modules/connectors/settings"
)

// Lister lists the connectors this deployment knows.
type Lister interface {
	ListConnectors(ctx context.Context) ([]db.Connector, error)
}

// Deps lists exactly what the use case needs.
type Deps struct {
	ConnectorsVaultBasePath string
	Connectors              Lister
	// Hooks are the connectors' lifecycle rules: SettingsDeleted deletes
	// what a connector keeps beside its settings (an OAuth connection's
	// tokens, on the Cloud edition).
	Hooks connectorhooks.Registry
	// VaultConfigured reports whether this process can reach a Vault;
	// vault.Configured when nil.
	VaultConfigured func() bool
}

type UseCase struct {
	deps  Deps
	store *connectorsettings.Store
}

func NewUseCase(deps Deps) *UseCase {
	if deps.VaultConfigured == nil {
		deps.VaultConfigured = vault.Configured
	}
	return &UseCase{deps: deps, store: connectorsettings.NewStore(deps.ConnectorsVaultBasePath)}
}

// Execute deletes, for every connector the deployment knows or has hooks
// for, the organization's settings and then what the connector keeps beside
// them, as deleting the settings does (SettingsDeleted). Vault keeps no list
// of an organization's paths, so every connector is asked; deleting a path
// that holds nothing is no error.
//
// It runs once the organization's rows are gone, so nothing it calls may
// need them. A failure does not stop the others: the error joins every one,
// naming its connector, never a value. Without a Vault there is nothing to
// delete.
func (h *UseCase) Execute(ctx context.Context, organizationID uuid.UUID) error {
	if !h.deps.VaultConfigured() {
		return nil
	}
	var errs []error
	names := map[string]bool{}
	for name := range h.deps.Hooks {
		names[name] = true
	}
	if h.deps.Connectors != nil {
		connectors, err := h.deps.Connectors.ListConnectors(ctx)
		if err != nil {
			// The connectors with hooks are still forgotten.
			errs = append(errs, fmt.Errorf("list the connectors: %w", err))
		}
		for _, connector := range connectors {
			names[connector.Name] = true
		}
	}
	for _, name := range slices.Sorted(maps.Keys(names)) {
		if err := h.store.Delete(ctx, organizationID, name); err != nil {
			errs = append(errs, fmt.Errorf("connector %s: delete the settings: %w", name, err))
		}
		// Even when the settings could not be deleted: what the connector
		// keeps beside them is no less the organization's.
		if err := h.deps.Hooks.For(name).SettingsDeleted(ctx, organizationID); err != nil {
			errs = append(errs, fmt.Errorf("connector %s: delete what it keeps beside the settings: %w", name, err))
		}
	}
	return errors.Join(errs...)
}
