// Package connectorhooks is what one connector runs at the moments of its lifecycle,
// over and above what every connector gets (a schema check, a Vault blob and
// an activation row).
//
// It is a port the connectors module owns and another module satisfies, by
// shape, without importing it: billing implements it for the connectors that
// configure a payment provider, so that refusing a key the provider rejects,
// refusing a disconnect while invoices still route there, and announcing the
// connection are the provider's rules, written once, rather than special
// cases inside the generic use cases. A connector without hooks behaves as it
// always has.
package connectorhooks

import (
	"context"

	"github.com/google/uuid"
)

// Hooks are one connector's lifecycle rules. Errors are returned to the caller
// as they are, so a hook answers with the calling use case's own code.
type Hooks interface {
	// PrepareSettings runs on PUT …/settings once the write-only fields are
	// merged and the readOnly members reset to their stored values, before
	// the schema check. It answers the settings to check and store: a
	// connector whose schema has readOnly members derives them here from the
	// write. It must not write anything. stored is nil on a first
	// configuration.
	PrepareSettings(ctx context.Context, organizationID uuid.UUID, merged, stored map[string]any) (map[string]any, error)
	// ValidateSettings runs on PUT …/settings once the write-only fields are
	// merged and the schema validated, before the connector is activated and
	// before anything is stored. stored is nil on a first configuration.
	ValidateSettings(ctx context.Context, organizationID uuid.UUID, merged, stored map[string]any) error
	// SettingsStored runs on PUT …/settings once the settings are stored,
	// with the ones stored. An error fails the write, whose settings stay
	// stored: what it does must be safe to do again on the next write.
	SettingsStored(ctx context.Context, organizationID uuid.UUID, settings map[string]any) error
	// SettingsDeleted runs on DELETE …/settings once the settings are
	// deleted, before the deactivation. An error fails the deletion, whose
	// settings stay deleted: what it does must be safe to do again on the
	// next one. It also runs once the organization itself is deleted, for
	// every connector, after its rows are gone: it must not need them, and
	// an error there is logged, not answered.
	SettingsDeleted(ctx context.Context, organizationID uuid.UUID) error
	// CanDeactivate guards DELETE …/activation and DELETE …/settings.
	// operation is the calling use case, the prefix of the code it refuses
	// with ("DeactivateConnector", "DeleteConnectorSettings").
	CanDeactivate(ctx context.Context, organizationID uuid.UUID, operation string) error
	// Activated runs in the transaction that inserted the activation row, and
	// only when it inserted it. settings are the ones being stored, or the
	// stored ones on an explicit activation; nil when there are none.
	Activated(ctx context.Context, organizationID uuid.UUID, settings map[string]any) error
	// Deactivated runs in the transaction that removed the activation row,
	// and only when it removed one. settings are the stored ones, read before
	// anything was deleted; nil when there are none.
	Deactivated(ctx context.Context, organizationID uuid.UUID, settings map[string]any) error
}

// Registry maps connector names to their hooks.
type Registry map[string]Hooks

// For returns the connector's hooks, or ones that do nothing.
func (r Registry) For(connectorName string) Hooks {
	if h, ok := r[connectorName]; ok && h != nil {
		return h
	}
	return none{}
}

// Has reports whether the connector has hooks of its own.
func (r Registry) Has(connectorName string) bool {
	h, ok := r[connectorName]
	return ok && h != nil
}

type none struct{}

func (none) PrepareSettings(_ context.Context, _ uuid.UUID, merged, _ map[string]any) (map[string]any, error) {
	return merged, nil
}

func (none) ValidateSettings(context.Context, uuid.UUID, map[string]any, map[string]any) error {
	return nil
}
func (none) SettingsStored(context.Context, uuid.UUID, map[string]any) error { return nil }
func (none) SettingsDeleted(context.Context, uuid.UUID) error                { return nil }
func (none) CanDeactivate(context.Context, uuid.UUID, string) error          { return nil }
func (none) Activated(context.Context, uuid.UUID, map[string]any) error      { return nil }
func (none) Deactivated(context.Context, uuid.UUID, map[string]any) error    { return nil }
