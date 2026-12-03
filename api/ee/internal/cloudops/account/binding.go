package account

import (
	"context"
	"errors"

	"github.com/google/uuid"
)

// BillingBinding names the current owned relation, not merely the legacy
// tenant-derived slug. Generation changes on reassignment, including a swap
// back to the previous instance or customer.
type BillingBinding struct {
	TenantID, VendorOrg, DeploymentID, Generation uuid.UUID
	InstanceID, CustomerID                        uuid.UUID
}

// BillingRegistry verifies the exact deployed tenant-to-customer relationship
// in the current authoritative registry. Only a confirmed absence in that
// registry can return ErrNoBinding; a missing row behind a mapping cannot.
type BillingRegistry interface {
	ResolveBillingBinding(context.Context, uuid.UUID) (BillingBinding, error)
}

// BoundBillingSource is one narrow, non-reporting KbK read. It verifies that
// the binding still owns the instance and customer during its coherent read.
// Return the verified identities from that snapshot, never echoed input.
// This port does not mint a customer session or grant payment/paid authority.
type BoundBillingSource interface {
	ReadBoundBilling(context.Context, BillingBinding) (BillingSnapshot, error)
}

type BillingSnapshot struct {
	Binding            BillingBinding
	InstanceSlug       string
	LicenseSlug        string
	SubscriptionStatus string
	NumericUsage       []ObservedMetric
}

var errBillingUnverified = errors.New("Cloud billing relationship could not be verified")

// ScopedBillingReader is an unmounted coordinator. VendorOrg and DeploymentID
// are installation pins; callers cannot supply them. The registry and live
// KbK drivers still belong to separate, purpose-bound runtime composition.
type ScopedBillingReader struct {
	VendorOrg, DeploymentID uuid.UUID
	Registry                BillingRegistry
	Source                  BoundBillingSource
}

var _ BillingReader = ScopedBillingReader{}

func (r ScopedBillingReader) ReadPlanUsage(ctx context.Context, tenant uuid.UUID) (BoundPlanUsage, error) {
	if tenant == uuid.Nil || r.VendorOrg == uuid.Nil || r.DeploymentID == uuid.Nil || r.Registry == nil || r.Source == nil || ctx.Err() != nil {
		return BoundPlanUsage{}, errBillingUnverified
	}
	bounded, cancel := context.WithTimeout(ctx, readTimeout)
	defer cancel()
	readCtx := withoutValues{bounded}
	binding, err := r.Registry.ResolveBillingBinding(readCtx, tenant)
	if ctx.Err() != nil || bounded.Err() != nil {
		return BoundPlanUsage{}, errBillingUnverified
	}
	if errors.Is(err, ErrNoBinding) && binding == (BillingBinding{}) {
		return BoundPlanUsage{}, ErrNoBinding
	}
	if err != nil || binding.TenantID != tenant || binding.VendorOrg != r.VendorOrg || binding.DeploymentID != r.DeploymentID ||
		binding.Generation == uuid.Nil || binding.InstanceID == uuid.Nil || binding.CustomerID == uuid.Nil {
		return BoundPlanUsage{}, errBillingUnverified
	}

	snapshot, err := r.Source.ReadBoundBilling(readCtx, binding)
	if err != nil || ctx.Err() != nil || bounded.Err() != nil || snapshot.Binding != binding {
		return BoundPlanUsage{}, errBillingUnverified
	}
	out := BoundPlanUsage{TenantID: tenant, InstanceID: binding.InstanceID, CustomerID: binding.CustomerID,
		InstanceSlug: snapshot.InstanceSlug, LicenseSlug: snapshot.LicenseSlug, SubscriptionStatus: snapshot.SubscriptionStatus,
		NumericUsage: snapshot.NumericUsage}
	if _, ok := project(tenant, out); !ok {
		return BoundPlanUsage{}, errBillingUnverified
	}
	// A positive snapshot is unusable if the relationship changed while the
	// remote read was in progress. Never downgrade that to "no account".
	current, err := r.Registry.ResolveBillingBinding(readCtx, tenant)
	if err != nil || ctx.Err() != nil || bounded.Err() != nil || current != binding {
		return BoundPlanUsage{}, errBillingUnverified
	}
	return out, nil
}
