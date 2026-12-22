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
	"log/slog"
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
	// tokens, where the deployment offers one).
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
// naming its connector, never a value, under the organization's Vault path.
//
// Without a Vault in this process nothing is deleted, and a warning names
// the organization's path: a deployment without one keeps nothing there, but
// a process configured apart from the API server's (an operator's admin
// CLI without VAULT_ADDR) leaves the secrets the server wrote.
func (h *UseCase) Execute(ctx context.Context, organizationID uuid.UUID) error {
	if !h.deps.VaultConfigured() {
		if names, _ := h.connectorNames(ctx); len(names) > 0 {
			slog.WarnContext(ctx, "organization deleted in a process with no Vault configured (VAULT_ADDR): "+
				"its connector secrets were not deleted; if this deployment keeps connector settings in Vault, delete what is under the path by hand",
				"organization_id", organizationID, "vault_path", h.store.OrganizationPath(organizationID), "connectors", names)
		}
		return nil
	}
	names, err := h.connectorNames(ctx)
	var errs []error
	if err != nil {
		// The connectors with hooks are still forgotten.
		errs = append(errs, err)
	}
	for _, name := range names {
		if err := h.store.Delete(ctx, organizationID, name); err != nil {
			errs = append(errs, fmt.Errorf("connector %s: delete the settings: %w", name, err))
		}
		// Even when the settings could not be deleted: what the connector
		// keeps beside them is no less the organization's.
		if err := h.deps.Hooks.For(name).SettingsDeleted(ctx, organizationID); err != nil {
			errs = append(errs, fmt.Errorf("connector %s: delete what it keeps beside the settings: %w", name, err))
		}
	}
	if len(errs) > 0 {
		return fmt.Errorf("under %s: %w", h.store.OrganizationPath(organizationID), errors.Join(errs...))
	}
	return nil
}

// connectorNames are the connectors the deployment knows or has hooks for,
// sorted. A listing that fails still answers the hooked ones, with its
// error.
func (h *UseCase) connectorNames(ctx context.Context) ([]string, error) {
	var listErr error
	names := map[string]bool{}
	for name := range h.deps.Hooks {
		names[name] = true
	}
	if h.deps.Connectors != nil {
		connectors, err := h.deps.Connectors.ListConnectors(ctx)
		if err != nil {
			listErr = fmt.Errorf("list the connectors: %w", err)
		}
		for _, connector := range connectors {
			names[connector.Name] = true
		}
	}
	return slices.Sorted(maps.Keys(names)), listErr
}
