package demo

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
)

type continuationAuthorityFake struct {
	member   func(context.Context, SeedStartRequest) (seedMembership, error)
	delegate func(context.Context, SeedStartReceipt, seedDelegateRef) (seedDelegation, error)
}

func (f continuationAuthorityFake) currentSeedMember(ctx context.Context, req SeedStartRequest) (seedMembership, error) {
	return f.member(ctx, req)
}

func (f continuationAuthorityFake) currentOpsDelegation(ctx context.Context, claim SeedStartReceipt, ref seedDelegateRef) (seedDelegation, error) {
	return f.delegate(ctx, claim, ref)
}

func TestContinuationProjectsFreshScopedAuthority(t *testing.T) {
	r := continuationTestReceipt()
	ref := seedDelegateRef{Account: uuid.New(), Delegation: uuid.New()}
	membership := uuid.New()
	db := &continuationDispatchDB{t: t, want: seedReceiptArgs(r)}
	authorityReads, flagReads := 0, 0
	delegationEnd := r.ValidUntil.Add(-time.Minute)
	isolated := func(ctx context.Context) {
		_, ok := principal.FromContext(ctx)
		require.False(t, ok)
		end, ok := ctx.Deadline()
		require.True(t, ok)
		require.False(t, end.After(r.ValidUntil))
	}
	cont := seedContinuation{
		fence: &seedContinuationStore{db},
		authority: continuationAuthorityFake{
			member: func(ctx context.Context, req SeedStartRequest) (seedMembership, error) {
				isolated(ctx)
				require.Equal(t, r.Request, req)
				authorityReads++
				return seedMembership{req.Organization, req.Actor, membership, []string{scope.WriteAll()}, true}, nil
			},
			delegate: func(ctx context.Context, got SeedStartReceipt, d seedDelegateRef) (seedDelegation, error) {
				isolated(ctx)
				require.Equal(t, r, got)
				require.Equal(t, ref, d)
				return seedDelegation{r, ref, membership, scope.Write(scope.Entitlements), delegationEnd}, nil
			},
		},
		flags: seedFlagsFunc(func(ctx context.Context, org uuid.UUID, flag string) (bool, error) {
			isolated(ctx)
			require.Equal(t, r.Request.Organization, org)
			require.Equal(t, demoFlag, flag)
			flagReads++
			return true, nil
		}),
	}
	ctx := principal.ContextWithPrincipal(context.Background(), &principal.Principal{Token: "not forwarded"})
	var escaped *seedDispatch
	require.NoError(t, cont.dispatch(ctx, r, func(run *seedDispatch) error {
		escaped = run
		require.True(t, db.taken)
		for _, step := range []struct {
			code     seedStep
			required string
		}{
			{seedReadBilling, scope.Read(scope.Billing)}, {seedCreateOpsAccount, scope.Write(scope.Tokens)},
		} {
			require.NoError(t, run.step(step.code, seedDelegateRef{}, func(ctx context.Context, grant seedStepAuthority) error {
				isolated(ctx)
				require.Equal(t, seedStepAuthority{Run: r, ActingUser: r.Request.Actor, Membership: membership, RequiredScope: step.required}, grant)
				return nil
			}))
		}
		return run.step(seedCreateEntitlementGroup, ref, func(ctx context.Context, grant seedStepAuthority) error {
			isolated(ctx)
			end, _ := ctx.Deadline()
			require.Equal(t, delegationEnd, end)
			require.Equal(t, seedStepAuthority{Run: r, OpsAccount: ref.Account, Delegation: ref.Delegation, Membership: membership, RequiredScope: scope.Write(scope.Entitlements)}, grant)
			return nil
		})
	}))
	require.Equal(t, 4, authorityReads)
	require.Equal(t, 4, flagReads)
	never := func(context.Context, seedStepAuthority) error { t.Fatal("unexpected effect"); return nil }
	require.ErrorIs(t, escaped.step(seedCreateEntitlementGroup, ref, never), errSeedFence)
	require.ErrorIs(t, cont.dispatch(ctx, r, func(*seedDispatch) error {
		t.Fatal("duplicate dispatch")
		return nil
	}), errSeedFence)
}

func TestContinuationStopsWithoutEffectOrReplay(t *testing.T) {
	for _, name := range []string{
		"lost dispatch reply", "wrong member org", "wrong actor", "machine membership", "membership replaced", "membership gone", "member demoted",
		"sandbox disabled", "flag outage", "stale run", "delegate lookup failed", "wrong delegate org", "wrong delegate actor", "wrong delegate expiry",
		"wrong delegate attempt", "wrong delegate generation", "wrong delegate membership", "wrong account", "wrong delegation",
		"expired delegation", "delegate outlives claim", "wildcard delegation", "caller cannot delegate required scope", "ambiguous effect", "skip steps", "empty execution", "reentrant step",
	} {
		t.Run(name, func(t *testing.T) {
			r := continuationTestReceipt()
			ref := seedDelegateRef{Account: uuid.New(), Delegation: uuid.New()}
			m := seedMembership{r.Request.Organization, r.Request.Actor, uuid.New(), []string{scope.WriteAll()}, true}
			d := seedDelegation{r, ref, m.Membership, scope.Write(scope.Entitlements), r.ValidUntil}
			db := &continuationDispatchDB{t: t, want: seedReceiptArgs(r), loseReply: name == "lost dispatch reply"}
			var afterHumanSteps, dispatchEntered bool
			cont := seedContinuation{
				fence: &seedContinuationStore{db},
				authority: continuationAuthorityFake{
					member: func(context.Context, SeedStartRequest) (seedMembership, error) {
						return m, nil
					},
					delegate: func(context.Context, SeedStartReceipt, seedDelegateRef) (seedDelegation, error) {
						if name == "delegate lookup failed" {
							return seedDelegation{}, errors.New("unavailable")
						}
						return d, nil
					},
				},
				flags: seedFlagsFunc(func(context.Context, uuid.UUID, string) (bool, error) {
					if afterHumanSteps && name == "flag outage" {
						return true, errors.New("not authoritative")
					}
					return !(afterHumanSteps && name == "sandbox disabled"), nil
				}),
			}
			var failed error
			var effects int
			ambiguous := errors.New("ambiguous Core reply")
			effect := func(context.Context, seedStepAuthority) error {
				effects++
				if name == "ambiguous effect" && afterHumanSteps {
					return ambiguous
				}
				return nil
			}
			err := cont.dispatch(context.Background(), r, func(run *seedDispatch) error {
				dispatchEntered = true
				if name == "empty execution" {
					return nil
				}
				if name == "reentrant step" {
					return run.step(seedReadBilling, seedDelegateRef{}, func(context.Context, seedStepAuthority) error {
						effects++
						require.ErrorIs(t, run.step(seedReadBilling, seedDelegateRef{}, effect), errSeedFence)
						return nil
					})
				}
				if name != "skip steps" {
					require.NoError(t, run.step(seedReadBilling, seedDelegateRef{}, effect))
					require.NoError(t, run.step(seedCreateOpsAccount, seedDelegateRef{}, effect))
				}
				afterHumanSteps = true
				switch name {
				case "wrong member org":
					m.Organization = uuid.New()
				case "wrong actor":
					m.Actor = uuid.New()
				case "machine membership":
					m.Human = false
				case "membership replaced":
					m.Membership = uuid.New()
				case "membership gone":
					m.Membership = uuid.Nil
				case "member demoted":
					m.Scopes = nil
				case "stale run":
					db.drift = true
				case "wrong delegate org":
					d.Receipt.Request.Organization = uuid.New()
				case "wrong delegate actor":
					d.Receipt.Request.Actor = uuid.New()
				case "wrong delegate expiry":
					d.Receipt.ValidUntil = r.ValidUntil.Add(-time.Second)
				case "wrong delegate attempt":
					d.Receipt.Attempt = uuid.New()
				case "wrong delegate generation":
					d.Receipt.Generation = uuid.New()
				case "wrong delegate membership":
					d.Membership = uuid.New()
				case "wrong account":
					d.Ref.Account = uuid.New()
				case "wrong delegation":
					d.Ref.Delegation = uuid.New()
				case "expired delegation":
					d.ValidUntil = time.Now().Add(-time.Second)
				case "delegate outlives claim":
					d.ValidUntil = r.ValidUntil.Add(time.Second)
				case "wildcard delegation":
					d.Scope = scope.WriteAll()
				case "caller cannot delegate required scope":
					m.Scopes = []string{scope.Write(scope.Tokens)}
				}
				failed = run.step(seedCreateEntitlementGroup, ref, effect)
				require.Error(t, failed)
				require.ErrorIs(t, run.step(seedCreateEntitlementGroup, ref, effect), failed)
				return nil // swallowing a failed step cannot report a successful dispatch
			})
			switch name {
			case "lost dispatch reply":
				require.ErrorIs(t, err, errSeedDispatchUnknown)
				require.False(t, dispatchEntered)
				require.Zero(t, effects)
				require.True(t, db.taken, "the store may have committed before losing the reply")
				require.ErrorIs(t, cont.dispatch(context.Background(), r, func(*seedDispatch) error {
					t.Fatal("an ambiguous dispatch is not replay authority")
					return nil
				}), errSeedFence)
			case "skip steps", "empty execution":
				require.ErrorIs(t, err, errSeedFence)
				require.Zero(t, effects)
			case "reentrant step":
				require.ErrorIs(t, err, errSeedFence)
				require.Equal(t, 1, effects)
			case "ambiguous effect":
				require.ErrorIs(t, err, ambiguous)
				require.Equal(t, 3, effects)
			case "stale run":
				require.ErrorIs(t, err, errSeedFence)
				require.Equal(t, 2, effects)
			default:
				require.ErrorIs(t, err, ErrSeedDenied)
				require.Equal(t, 2, effects)
			}
		})
	}
}
