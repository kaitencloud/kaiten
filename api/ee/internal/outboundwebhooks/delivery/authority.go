package delivery

import (
	"context"
	"crypto/sha256"
	"sync/atomic"
	"time"

	"github.com/google/uuid"
)

const (
	readDeadline = 5 * time.Second
	// These bounds protect the start of a single effect, not a reusable grant.
	maxTransit = time.Second
	clockSkew  = 250 * time.Millisecond
	callLimit  = 10 * time.Second
)

type CommercialState string

const (
	CommercialActive CommercialState = "commercial_active"
	Trial            CommercialState = "trial"
	Suspended        CommercialState = "suspended"
	Revoked          CommercialState = "revoked"
)

// Snapshot is normalized from an uncached coherent KbK read of an explicit
// commercial assignment and its applicable effective grant. A billing product
// category such as PAID is not a commercial assignment.
type Snapshot struct {
	Binding
	Effect
	AssignmentID uuid.UUID
	Revision     int64
	State        CommercialState
	StartsAt     time.Time
	EndsAt       time.Time
	ObservedAt   time.Time
	Grant        *int64 // Number of events; nil means an explicitly absent grant.
}

// Authority reads a single installation-bound snapshot from the vendor. The
// adapter guarantees purpose-bound transport, coherent inputs and no fallback
// to old responses. It does not perform quota accounting or report usage.
type Authority interface {
	Read(context.Context, Binding, Effect) (Snapshot, error)
}

// effectContext preserves lifetime but not incoming credentials or Core's
// ambient transactions. The actor resolver remains on the original context.
type effectContext struct{ context.Context }

func (effectContext) Value(any) any { return nil }

type AdmissionRejection string

const (
	AdmissionIneligible  AdmissionRejection = "ineligible"
	AdmissionUnavailable AdmissionRejection = "authority_unavailable"
)

type sendAdmissionKey struct{}

// Only the worker can mint this local, single-dispatch permit after committing
// the send intent. Its deadline bounds the start, not the provider outcome.
type sendAdmission struct {
	binding Binding
	key     Key
	attempt uuid.UUID
	body    [sha256.Size]byte
	startBy time.Time
	now     func() time.Time
	used    atomic.Bool
}

func (w *Worker) admitSend(ctx context.Context, work Work, attempt uuid.UUID) (context.Context, context.CancelFunc, AdmissionRejection) {
	body := sha256.Sum256(work.Envelope)
	callCtx, cancel, startBy, denied := admittedCall(ctx, w.authority, w.now, work.Binding, Send)
	if denied != "" {
		return nil, nil, denied
	}
	return context.WithValue(callCtx, sendAdmissionKey{}, &sendAdmission{
		binding: work.Binding, key: work.Key, attempt: attempt, body: body, startBy: startBy, now: w.now,
	}), cancel, ""
}

func admit(ctx context.Context, authority Authority, clock func() time.Time, binding Binding, effect Effect) (context.Context, context.CancelFunc, AdmissionRejection) {
	callCtx, cancel, _, denied := admittedCall(ctx, authority, clock, binding, effect)
	return callCtx, cancel, denied
}

func admittedCall(ctx context.Context, authority Authority, clock func() time.Time, binding Binding, effect Effect) (context.Context, context.CancelFunc, time.Time, AdmissionRejection) {
	startBy, denied := ReadAdmission(ctx, authority, clock, binding, effect)
	if denied != "" {
		return nil, nil, time.Time{}, denied
	}

	// Do not extend the start budget with the operation's runtime budget.
	// An accepted operation may finish after the term ends; cancellation
	// isn't evidence that a remote mutation did not happen.
	callCtx, cancel := context.WithTimeout(effectContext{ctx}, callLimit)
	if ctx.Err() != nil || callCtx.Err() != nil || !clock().Before(startBy) {
		cancel()
		return nil, nil, time.Time{}, AdmissionUnavailable
	}
	return callCtx, cancel, startBy, ""
}

// ReadAdmission validates one fresh, exact-effect KbK decision. The returned
// deadline is the latest time to start that one effect; it's not a cached
// grant, a work lease, or a deadline for an already started operation. A
// caller must sample its clock again at dispatch and may not reuse the result
// for a later operation. This read does not do any work or quota accounting.
func ReadAdmission(ctx context.Context, authority Authority, clock func() time.Time, binding Binding, effect Effect) (time.Time, AdmissionRejection) {
	if authority == nil || clock == nil || ctx.Err() != nil || effect == "" {
		return time.Time{}, AdmissionUnavailable
	}
	started := clock()
	readCtx, cancel := context.WithTimeout(effectContext{ctx}, readDeadline)
	snapshot, err := authority.Read(readCtx, binding, effect)
	readErr := readCtx.Err()
	cancel()
	now := clock()
	startBy := snapshot.ObservedAt.Add(maxTransit - clockSkew)
	if err != nil || readErr != nil || ctx.Err() != nil || snapshot.Binding != binding || snapshot.Effect != effect ||
		snapshot.AssignmentID == uuid.Nil || snapshot.Revision < 1 || snapshot.StartsAt.IsZero() || !snapshot.EndsAt.After(snapshot.StartsAt) ||
		now.Before(started.Add(-clockSkew)) || !now.Before(started.Add(readDeadline)) ||
		snapshot.ObservedAt.Before(started.Add(-clockSkew)) || snapshot.ObservedAt.After(now.Add(clockSkew)) || !now.Before(startBy) ||
		(snapshot.Grant != nil && *snapshot.Grant < -1) {
		return time.Time{}, AdmissionUnavailable
	}
	switch snapshot.State {
	case Trial, Suspended, Revoked:
		return time.Time{}, AdmissionIneligible
	case CommercialActive:
	default:
		return time.Time{}, AdmissionUnavailable
	}
	termEnd := snapshot.EndsAt.Add(-clockSkew)
	if now.Add(-clockSkew).Before(snapshot.StartsAt) || !now.Before(termEnd) || snapshot.Grant == nil || *snapshot.Grant == 0 {
		return time.Time{}, AdmissionIneligible
	}
	if termEnd.Before(startBy) {
		startBy = termEnd
	}
	return startBy, ""
}
