package delivery

import (
	"context"
	"errors"
	"regexp"

	"github.com/google/uuid"
)

// The authority port lives below delivery and subscription HTTP handlers. A
// source is installation-owned, not selected from tenant or event input.
var errKbKAuthority = errors.New("KbK webhook authority could not be verified")

// InstallationAuthority constrains a driver to one approved vendor and fleet.
// Neither pin is supplied by the customer. KbK's own deployment and a fleet
// must use separately constructed drivers and never share a deployment ID.
type InstallationAuthority struct {
	VendorOrg, Deployment uuid.UUID
}

// CoherentAuthoritySource is the KbK-side read port. It resolves the exact
// current provider-app/instance/deployment relationship, explicit commercial
// assignment, applicable NUMBER grant and observation time in one owner-side
// view. An echo of caller input, an inferred PAID catalogue, an ordinary
// metric read or a cached result does not satisfy this contract. If it cannot
// verify the relation or cannot complete within the context, it returns error.
// The implementing store and KbK trust configuration are not supplied here.
type CoherentAuthoritySource interface {
	ReadCurrentWebhookAuthority(context.Context, Binding, Effect) (Snapshot, error)
}

// LocalKbKAuthority dispatches the same read in process when the serving
// instance is KbK itself. There is no recursive HTTP or fleet credential.
type LocalKbKAuthority struct {
	installation InstallationAuthority
	source       CoherentAuthoritySource
}

var _ Authority = (*LocalKbKAuthority)(nil)

func NewLocalKbKAuthority(installation InstallationAuthority, source CoherentAuthoritySource) (*LocalKbKAuthority, error) {
	if !installation.valid() || source == nil {
		return nil, errKbKAuthority
	}
	return &LocalKbKAuthority{installation: installation, source: source}, nil
}

func (r *LocalKbKAuthority) Read(ctx context.Context, binding Binding, effect Effect) (Snapshot, error) {
	if r == nil || r.source == nil || ctx.Err() != nil || !r.installation.accepts(binding, effect) {
		return Snapshot{}, errKbKAuthority
	}
	bounded, cancel := context.WithTimeout(ctx, readDeadline)
	defer cancel()
	snapshot, err := r.source.ReadCurrentWebhookAuthority(effectContext{bounded}, binding, effect)
	if err != nil || ctx.Err() != nil || bounded.Err() != nil || !validKbKSnapshot(snapshot, binding, effect) {
		return Snapshot{}, errKbKAuthority
	}
	return snapshot, nil
}

func (i InstallationAuthority) valid() bool {
	return i.VendorOrg != uuid.Nil && i.Deployment != uuid.Nil
}

var authorityAppUID = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.:-]{0,254}$`)

func (i InstallationAuthority) accepts(binding Binding, effect Effect) bool {
	// The accepted strings are explicit protocol operations, not routes, and do
	// not include vendor lifecycle, grant mutation, or account/payment access.
	switch effect {
	case Debit, Send, ManualResend, "endpoint_create", "endpoint_patch", "endpoint_delete":
	default:
		return false
	}
	return i.valid() && binding.VendorOrganization == i.VendorOrg && binding.Deployment == i.Deployment &&
		binding.Instance != uuid.Nil && binding.Entitlement != uuid.Nil && authorityAppUID.MatchString(binding.ProviderApp)
}

// This verifies the identity and shape of the reply. ReadAdmission performs
// the independent clock, commercial-window and one-effect admission checks.
func validKbKSnapshot(snapshot Snapshot, binding Binding, effect Effect) bool {
	switch snapshot.State {
	case CommercialActive, Trial, Suspended, Revoked:
	default:
		return false
	}
	return snapshot.Binding == binding && snapshot.Effect == effect && snapshot.AssignmentID != uuid.Nil &&
		snapshot.Revision > 0 && !snapshot.StartsAt.IsZero() && snapshot.EndsAt.After(snapshot.StartsAt) &&
		!snapshot.ObservedAt.IsZero() && (snapshot.Grant == nil || *snapshot.Grant >= -1)
}
