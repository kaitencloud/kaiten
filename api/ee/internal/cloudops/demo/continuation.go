package demo

import (
	"context"
	"time"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/pkg/scope"
)

type seedDispatchFence interface {
	takeSeedDispatch(context.Context, SeedStartReceipt) error
	currentSeedDispatch(context.Context, SeedStartReceipt) error
}

// These ports must resolve current stored records, including human eligibility,
// active membership and any revocation/expiry. A grant cache or a caller-built
// principal is not a suitable implementation. Membership identifies the exact
// active membership incarnation; removal/recreation must change it.
type seedAuthoritySource interface {
	currentSeedMember(context.Context, SeedStartRequest) (seedMembership, error)
	currentOpsDelegation(context.Context, SeedStartReceipt, seedDelegateRef) (seedDelegation, error)
}

type seedMembership struct {
	Organization, Actor, Membership uuid.UUID
	Scopes                          []string
	Human                           bool
}

type seedDelegateRef struct{ Account, Delegation uuid.UUID }

// A resolver must inspect the exact recorded Ops Team delegation and active
// account. No slug/name matching, separate broad token, or implicit account
// takeover is allowed. Scope is the exact attenuated scope for one step, not
// a grant inferred from or substituted for a broader delegation.
type seedDelegation struct {
	Receipt    SeedStartReceipt
	Ref        seedDelegateRef
	Membership uuid.UUID
	Scope      string
	ValidUntil time.Time
}

// Three initial operations to exercise the authority switch, not a seed
// recipe or a delegation issuer. Later operations need their own reviewed
// scope and resource checks; do not accept arbitrary scope strings.
type seedStep uint8

const (
	seedReadBilling seedStep = iota + 1
	seedCreateOpsAccount
	seedCreateEntitlementGroup
)

type seedStepAuthority struct {
	Run           SeedStartReceipt
	ActingUser    uuid.UUID // human steps only
	OpsAccount    uuid.UUID // delegated steps only
	Delegation    uuid.UUID
	Membership    uuid.UUID
	RequiredScope string
}

type seedContinuation struct {
	fence     seedDispatchFence
	authority seedAuthoritySource
	flags     flagSource
}

// dispatch accepts only an internal, confirmed receipt. The caller supplies a
// worker/shutdown context, never the request's lifetime. The trusted worker
// calls step synchronously and does not retain the dispatch or step authority.
// There is deliberately no polling, resume, or automatic error compensation.
func (c seedContinuation) dispatch(ctx context.Context, r SeedStartReceipt, execute func(*seedDispatch) error) error {
	if c.fence == nil || c.authority == nil || c.flags == nil || execute == nil || !validSeedReceipt(r, time.Now()) || ctx.Err() != nil {
		return errSeedFence
	}
	bounded, cancel := context.WithDeadline(ctx, r.ValidUntil)
	defer cancel()
	ctx = seedContext{bounded}
	m, err := c.admitMember(ctx, r)
	if err != nil {
		return err
	}
	if err := c.fence.takeSeedDispatch(ctx, r); err != nil {
		return err
	}
	if ctx.Err() != nil {
		return errSeedDispatchUnknown
	}
	run := seedDispatch{continuation: c, ctx: ctx, receipt: r, membership: m.Membership, next: seedReadBilling}
	err = execute(&run)
	if run.stopped != nil {
		return run.stopped
	}
	if err != nil {
		return err
	}
	if run.next != seedCreateEntitlementGroup+1 {
		return errSeedFence // stopping early is not a completed dispatch
	}
	return ctx.Err()
}

func (c seedContinuation) admitMember(ctx context.Context, r SeedStartReceipt) (seedMembership, error) {
	m, err := c.authority.currentSeedMember(ctx, r.Request)
	if err != nil || !m.Human || m.Actor != r.Request.Actor || m.Organization != r.Request.Organization || m.Membership == uuid.Nil ||
		!scope.HasScope(m.Scopes, scope.Write(scope.Tokens)) || ctx.Err() != nil {
		return seedMembership{}, ErrSeedDenied
	}
	on, err := c.flags.BooleanValue(ctx, r.Request.Organization, demoFlag)
	if err != nil || !on || ctx.Err() != nil {
		return seedMembership{}, ErrSeedDenied
	}
	return m, nil
}

type seedDispatch struct {
	continuation seedContinuation
	ctx          context.Context
	receipt      SeedStartReceipt
	membership   uuid.UUID
	next         seedStep
	stopped      error
	inStep       bool
}

// step guards one domain call, never a batch or an authority token to reuse.
// The typed Core adapter must check the exact resource and enforce live
// authority at its effect boundary. The SaaS read is not atomic with Core.
func (r *seedDispatch) step(step seedStep, ref seedDelegateRef, effect func(context.Context, seedStepAuthority) error) error {
	if r.stopped != nil {
		return r.stopped
	}
	if r.ctx.Err() != nil || r.inStep || step != r.next || effect == nil {
		r.stopped = errSeedFence
		return r.stopped
	}
	r.inStep = true
	err := r.authorizeStep(step, ref, effect)
	r.inStep = false
	if r.stopped != nil {
		return r.stopped // preserve a refusal from any attempted re-entry
	}
	r.stopped = err
	if err == nil {
		r.next++
	}
	return err
}

func (r *seedDispatch) authorizeStep(step seedStep, ref seedDelegateRef, effect func(context.Context, seedStepAuthority) error) error {
	ctx, c, claim := r.ctx, r.continuation, r.receipt
	var required string
	switch step {
	case seedReadBilling:
		required = scope.Read(scope.Billing)
	case seedCreateOpsAccount:
		required = scope.Write(scope.Tokens)
	case seedCreateEntitlementGroup:
		required = scope.Write(scope.Entitlements)
	default:
		return errSeedFence
	}
	m, err := c.admitMember(ctx, claim)
	if err != nil || m.Membership != r.membership || !scope.HasScope(m.Scopes, required) {
		return ErrSeedDenied
	}
	grant := seedStepAuthority{Run: claim, Membership: m.Membership, RequiredScope: required}
	if step == seedCreateEntitlementGroup {
		if ref.Account == uuid.Nil || ref.Account == m.Actor || ref.Delegation == uuid.Nil {
			return ErrSeedDenied
		}
		d, err := c.authority.currentOpsDelegation(ctx, claim, ref)
		if err != nil || d.Ref != ref || d.Membership != m.Membership || d.Scope != required ||
			!sameSeedReceipt(d.Receipt, claim) || !time.Now().Before(d.ValidUntil) || d.ValidUntil.After(claim.ValidUntil) {
			return ErrSeedDenied
		}
		var cancel context.CancelFunc
		ctx, cancel = context.WithDeadline(ctx, d.ValidUntil)
		defer cancel()
		grant.OpsAccount, grant.Delegation = ref.Account, ref.Delegation
	} else {
		if ref != (seedDelegateRef{}) {
			return ErrSeedDenied
		}
		grant.ActingUser = m.Actor
	}
	if err := c.fence.currentSeedDispatch(ctx, claim); err != nil {
		return err
	}
	deadline, bounded := ctx.Deadline() // includes the shorter delegation lifetime
	if ctx.Err() != nil || !bounded || !time.Now().Before(deadline) {
		return errSeedFence
	}
	if err := effect(ctx, grant); err != nil {
		// May have crossed its effect boundary. No retries, finish, or cleanup.
		return err
	}
	return ctx.Err()
}

func sameSeedReceipt(got, want SeedStartReceipt) bool {
	return sameSeedRequest(got.Request, want.Request) && got.Attempt == want.Attempt && got.Generation == want.Generation &&
		got.ValidUntil.Equal(want.ValidUntil)
}
