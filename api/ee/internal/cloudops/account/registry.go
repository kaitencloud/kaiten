package account

import (
	"context"
	"errors"

	"github.com/google/uuid"
)

// BillingRegistryKey scopes every lookup, including a confirmed absence.
// Only TenantID varies between calls to one registry adapter.
type BillingRegistryKey struct {
	TenantID, VendorOrg, DeploymentID uuid.UUID
}

type BillingBindingState uint8

const (
	BillingBindingCurrent BillingBindingState = iota + 1
	BillingBindingAbsent
)

// BillingRegistryRecord is one coherent lookup result. Key describes the scope
// the source actually verified, not just the input it was given. An absent
// record has no generation, instance or customer. Zero state is unverified.
type BillingRegistryRecord struct {
	Key                                BillingRegistryKey
	State                              BillingBindingState
	Generation, InstanceID, CustomerID uuid.UUID
}

// AuthoritativeBillingBindingSource is the trusted owner-side lookup port. Each
// call must honor cancellation and read current state from the binding owner,
// not a cache, event projection or correlation by slug or provider ID. Return
// absent only after verifying there is no binding for this exact key; pending,
// partial, conflicting, stale or inaccessible data is an error. A reassignment
// must receive a new generation even if the previous IDs are later restored.
// No deployed implementation is assumed by this package.
type AuthoritativeBillingBindingSource interface {
	LookupBillingBinding(context.Context, BillingRegistryKey) (BillingRegistryRecord, error)
}

// SourceBillingRegistry adapts an explicitly selected authoritative lookup to
// BillingRegistry. It does not discover or authenticate a source; that is the
// responsibility of the trusted installation composition.
type SourceBillingRegistry struct {
	vendorOrg, deploymentID uuid.UUID
	source                  AuthoritativeBillingBindingSource
}

var _ BillingRegistry = (*SourceBillingRegistry)(nil)

func NewSourceBillingRegistry(vendorOrg, deploymentID uuid.UUID, source AuthoritativeBillingBindingSource) (*SourceBillingRegistry, error) {
	if vendorOrg == uuid.Nil || deploymentID == uuid.Nil || source == nil {
		return nil, errors.New("invalid Cloud billing registry configuration")
	}
	return &SourceBillingRegistry{vendorOrg: vendorOrg, deploymentID: deploymentID, source: source}, nil
}

func (r *SourceBillingRegistry) ResolveBillingBinding(ctx context.Context, tenant uuid.UUID) (BillingBinding, error) {
	if r == nil || r.source == nil || tenant == uuid.Nil || ctx.Err() != nil {
		return BillingBinding{}, errBillingUnverified
	}
	bounded, cancel := context.WithTimeout(ctx, readTimeout)
	defer cancel()
	key := BillingRegistryKey{TenantID: tenant, VendorOrg: r.vendorOrg, DeploymentID: r.deploymentID}
	record, err := r.source.LookupBillingBinding(withoutValues{bounded}, key)
	if err != nil || ctx.Err() != nil || bounded.Err() != nil || record.Key != key {
		return BillingBinding{}, errBillingUnverified
	}
	switch record.State {
	case BillingBindingAbsent:
		if record.Generation == uuid.Nil && record.InstanceID == uuid.Nil && record.CustomerID == uuid.Nil {
			return BillingBinding{}, ErrNoBinding
		}
	case BillingBindingCurrent:
		if record.Generation != uuid.Nil && record.InstanceID != uuid.Nil && record.CustomerID != uuid.Nil {
			return BillingBinding{
				TenantID: record.Key.TenantID, VendorOrg: record.Key.VendorOrg, DeploymentID: record.Key.DeploymentID,
				Generation: record.Generation, InstanceID: record.InstanceID, CustomerID: record.CustomerID,
			}, nil
		}
	}
	return BillingBinding{}, errBillingUnverified
}
