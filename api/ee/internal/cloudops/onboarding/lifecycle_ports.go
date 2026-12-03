package onboarding

import (
	"context"

	"github.com/google/uuid"
)

// LifecycleScope identifies one owned incarnation of a KbK instance. The
// generation changes on authority, destination, or ownership changes. It is
// not a timestamp from the webhook and is never inferred from a slug.
type LifecycleScope struct {
	DeploymentID, InstanceID, ZoneID uuid.UUID
	Generation                       uint64
}

type LifecycleMappingKind uint8

const (
	// AcceptedCheckoutMapping proves the accepted session's instance is live
	// and is either unplaced or already at this exact checkout placement.
	AcceptedCheckoutMapping LifecycleMappingKind = iota + 1
	// PreDeleteTombstone proves this exact incarnation was deleted and has
	// not been restored or replaced under the same authority.
	PreDeleteTombstone
)

// CheckoutOwnerInvitation is an accepted-session assignment, not a membership
// grant. The email is protected intent data, never a bearer or a log field.
type CheckoutOwnerInvitation struct {
	SessionID uuid.UUID
	Email     string
}

type CheckoutPlacement struct {
	Owner      CheckoutOwnerInvitation
	InviteOnly bool
}

type ClerkOrganizationRef struct{ ApplicationID, OrganizationID string }

type SvixApplicationRef struct {
	EnvironmentID, ApplicationID string
	UID                          uuid.UUID
}

// LifecycleMapping holds exact authority facts. A tombstone identifies both
// previously bound provider resources; mere absence on KbK is not a tombstone.
type LifecycleMapping struct {
	Scope    LifecycleScope
	Kind     LifecycleMappingKind
	Checkout CheckoutOwnerInvitation
	Clerk    ClerkOrganizationRef
	Svix     SvixApplicationRef
}

// LifecycleDelivery pairs the original authorized delivery/generation with a
// fresh snapshot of authority. Origin must come from independent source
// evidence for this exact delivery; copying Current into Origin based solely
// on a signed event and today's mapping is not an implementation of this port.
type LifecycleDelivery struct {
	Event           VendorEvent
	Origin, Current LifecycleMapping
}

type LifecycleStep uint8

const (
	AssignCheckoutForInvitation LifecycleStep = iota + 1
	RemoveSvixApplication
	RemoveClerkOrganization
)

// LifecycleIntent describes one mutation only. Scope is always present; only
// the selected step's arguments are populated. The store compares all fields.
type LifecycleIntent struct {
	Scope    LifecycleScope
	Step     LifecycleStep
	Checkout CheckoutPlacement
	Svix     SvixApplicationRef
	Clerk    ClerkOrganizationRef
}

type LifecycleStepState uint8

const (
	// DispatchOnce is a one-shot grant from the transaction that inserted the
	// intent, not a persistent state or an expiring lease.
	DispatchOnce LifecycleStepState = iota + 1
	InDoubt
	StepApplied
	StepRefused
)

type LifecycleAttempt struct {
	Intent LifecycleIntent
	Claim  uuid.UUID
	State  LifecycleStepState
}

type LifecycleOutcome uint8

const (
	OutcomeUnknown LifecycleOutcome = iota
	// OutcomeApplied proves the exact intended result and no write still in
	// flight. Matching current state alone does not prove this for an in-doubt
	// claim whose dispatcher could still write.
	OutcomeApplied
	// OutcomeRefused proves no effect and no delayed write. It is not a grant
	// to try again. Timeout, conflict and bare not-found are not this proof.
	OutcomeRefused
)

type LifecycleEvidence struct {
	Claim   uuid.UUID
	Outcome LifecycleOutcome
}

// LifecycleStore is a feature-local authority/journal port, not the callback
// parser, a scheduler, or a transaction spanning providers. There is no
// implementation in the serving graph. Its atomic operations must enforce:
//
//   - Authenticate the original delivery binding. ReserveEffect and
//     CommitReceipt require the current mapping/generation as well as the
//     exact original event. Resolve reads by the
//     deployment and delivery key, never by a payload-selected provider/slug.
//     Only Cloud-owned instances and destinations are eligible; the vendor's
//     KbK identity environment is not a Cloud lifecycle target.
//   - Reserve durably inserts exact intent and a unique claim before granting
//     DispatchOnce. A committed insert with a lost response is InDoubt. Work
//     identity is instance/scope/step, not delivery ID: another authorized
//     delivery for the same immutable work must see its existing state.
//   - Keep unresolved claims fenced across generations and conflicting work
//     on the instance (including checkout, tombstoning, remap and other
//     writers). A lease or request timeout must not permit overlapping writes.
//   - RecordOutcome is a conditional commit for the original event, exact
//     generation, intent and claim. It can preserve a known outcome after
//     admission closes without granting anything or advancing a later step.
//     Completed state never regresses. CommitReceipt checks the identical
//     plan is applied and returns a committed disposition for the event.
//
// Current retains the same authority while an effect converges (for example
// an accepted checkout that now has its exact assigned zone). Tombstone proof
// must be retained even after provider deletion. Both must reject drift.
type LifecycleStore interface {
	ResolveDelivery(ctx context.Context, deployment uuid.UUID, deliveryID string) (LifecycleDelivery, error)
	ReserveEffect(ctx context.Context, event VendorEvent, mapping LifecycleMapping, intent LifecycleIntent) (LifecycleAttempt, error)
	RecordOutcome(ctx context.Context, event VendorEvent, mapping LifecycleMapping, attempt LifecycleAttempt, outcome LifecycleOutcome) error
	CommitReceipt(ctx context.Context, event VendorEvent, mapping LifecycleMapping, intents []LifecycleIntent) (Acceptance, error)
}

// LifecycleEffects only accepts scoped commands. Mutations require the exact
// reserved claim and must be fenced at the destination or by proved exclusive
// ownership for the duration. The adapter may not silently retry a mutation.
// ObserveEffect is read-only and may report a definite outcome only with
// authoritative evidence for the exact claim and target, including quiescence.
type LifecycleEffects interface {
	// Patch by immutable KbK ID with expected authority/generation and current
	// placement checked by the writer. Set zone, checkout-session stamp, owner,
	// ownerInviteOnly=true and the legacy planBilling=true marker as one patch;
	// preserve unrelated fields. Refuse a false InviteOnly; do not bind a user
	// or grant membership.
	AssignCheckout(ctx context.Context, claim uuid.UUID, scope LifecycleScope, placement CheckoutPlacement) LifecycleEvidence
	// Both deletes address immutable resource IDs within the bound destination.
	// Prove the Svix UID relation and the Clerk instance stamp respectively;
	// no lookup or deletion by mutable slug or inferred provider resource.
	DeleteSvixApp(ctx context.Context, claim uuid.UUID, scope LifecycleScope, target SvixApplicationRef) LifecycleEvidence
	DeleteClerkOrg(ctx context.Context, claim uuid.UUID, scope LifecycleScope, target ClerkOrganizationRef) LifecycleEvidence
	ObserveEffect(ctx context.Context, attempt LifecycleAttempt) LifecycleEvidence
}
