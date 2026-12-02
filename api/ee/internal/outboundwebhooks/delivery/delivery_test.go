package delivery

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

var errLostReply = errors.New("reply lost")

// fixture is a synthetic journal/authority/provider; it does not exercise
// SQL durability, provider idempotency, acknowledgements, or the legacy fence.
type fixture struct {
	t     *testing.T
	work  Work
	id    uuid.UUID
	time  time.Time
	calls []string

	claimed      bool
	done         Disposition
	change       func(Effect, *Snapshot) error
	failAt       string
	failFinish   bool
	cancelOnSend func()
	debit        DebitResult
	send         SendResult
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	org := uuid.New()
	return &fixture{
		t: t,
		work: Work{
			Key:               Key{Organization: org, MessageID: "event-42"},
			InboxOrganization: org.String(),
			Binding: Binding{
				VendorOrganization: uuid.New(), Instance: uuid.New(), Deployment: uuid.New(),
				Entitlement: uuid.New(), ProviderApp: "app-bound",
			},
			Envelope: []byte(`{"id":"event-42"}`),
		},
		id: uuid.New(), time: time.Date(2026, 12, 1, 16, 0, 0, 0, time.UTC),
		debit: DebitAccepted, send: SendAccepted,
	}
}

func (f *fixture) step(name string) error {
	f.calls = append(f.calls, name)
	if name == f.failAt {
		return errLostReply
	}
	return nil
}

func (f *fixture) Claim(_ context.Context, work Work) (Claim, error) {
	require.Equal(f.t, f.work, work)
	if err := f.step("claim"); err != nil {
		return Claim{}, err
	}
	if f.claimed || f.done.Status != "" {
		return Claim{Recorded: f.done.Status}, nil
	}
	f.claimed = true
	return Claim{Attempt: f.id}, nil
}

func (f *fixture) Intent(_ context.Context, id uuid.UUID, effect Effect, previous DebitResult) error {
	require.Equal(f.t, f.id, id)
	if effect == Send {
		require.Equal(f.t, f.debit, previous)
	} else {
		require.Empty(f.t, previous)
	}
	return f.step("intent:" + string(effect))
}

func (f *fixture) Finish(ctx context.Context, id uuid.UUID, disposition Disposition) error {
	require.Equal(f.t, f.id, id)
	require.NoError(f.t, ctx.Err())
	due, bounded := ctx.Deadline()
	require.True(f.t, bounded)
	require.LessOrEqual(f.t, time.Until(due), finishDeadline)
	if err := f.step("finish"); err != nil || f.failFinish {
		if err == nil {
			return errLostReply
		}
		return err
	}
	f.done = disposition
	return nil
}

func (f *fixture) Read(ctx context.Context, binding Binding, effect Effect) (Snapshot, error) {
	require.Equal(f.t, f.work.Binding, binding)
	due, ok := ctx.Deadline()
	require.True(f.t, ok)
	require.LessOrEqual(f.t, time.Until(due), readDeadline)
	if err := f.step("read:" + string(effect)); err != nil {
		return Snapshot{}, err
	}
	grant := int64(-1)
	s := Snapshot{
		Binding: binding, Effect: effect, AssignmentID: f.id, Revision: 1, State: CommercialActive,
		StartsAt: f.time.Add(-time.Hour), EndsAt: f.time.Add(time.Hour), ObservedAt: f.time, Grant: &grant,
	}
	if f.change != nil {
		return s, f.change(effect, &s)
	}
	return s, nil
}

func (f *fixture) Debit(ctx context.Context, work Work, id uuid.UUID) (DebitResult, error) {
	f.checkEffect(ctx, work, id)
	return f.debit, f.step("debit")
}

func (f *fixture) Send(ctx context.Context, work Work, id uuid.UUID) (SendResult, error) {
	f.checkEffect(ctx, work, id)
	if f.cancelOnSend != nil {
		f.cancelOnSend()
	}
	return f.send, f.step("send")
}

func (f *fixture) checkEffect(ctx context.Context, work Work, id uuid.UUID) {
	require.NoError(f.t, ctx.Err())
	require.Equal(f.t, f.work, work)
	require.Equal(f.t, f.id, id)
	due, ok := ctx.Deadline()
	require.True(f.t, ok)
	require.LessOrEqual(f.t, time.Until(due), callLimit)
}

func (f *fixture) worker(t *testing.T) *Worker {
	t.Helper()
	w, err := New(f, f, f)
	require.NoError(t, err)
	w.now = func() time.Time { return f.time }
	return w
}

func TestDeliverClaimsBeforeEffectsAndReadsRightsSeparately(t *testing.T) {
	for _, debit := range []DebitResult{DebitAccepted, DebitSoftOveruse} {
		t.Run(string(debit), func(t *testing.T) {
			f := newFixture(t)
			f.debit = debit
			w := f.worker(t)
			require.NoError(t, w.Deliver(t.Context(), f.work))
			require.Equal(t, []string{"claim", "intent:debit", "read:debit", "debit", "intent:send", "read:send", "send", "finish"}, f.calls)
			require.Equal(t, Disposition{Status: Delivered, Debit: debit, Send: SendAccepted, Reason: "send_accepted"}, f.done)

			f.calls = nil
			require.NoError(t, w.Deliver(t.Context(), f.work))
			require.Equal(t, []string{"claim"}, f.calls, "a recorded duplicate does not read, spend, or send")
		})
	}
}

func TestDeliverDoesNotSendWhenSecondAdmissionFails(t *testing.T) {
	for _, reason := range []string{"revoked", "unavailable", "expired"} {
		t.Run(reason, func(t *testing.T) {
			f := newFixture(t)
			f.change = func(e Effect, s *Snapshot) error {
				if e == Send {
					switch reason {
					case "revoked":
						s.State, s.Revision = Revoked, 2
					case "expired":
						s.EndsAt = f.time.Add(clockSkew)
					case "unavailable":
						return errLostReply
					}
				}
				return nil
			}
			require.NoError(t, f.worker(t).Deliver(t.Context(), f.work))
			require.Equal(t, []string{"claim", "intent:debit", "read:debit", "debit", "intent:send", "read:send", "finish"}, f.calls)
			require.Equal(t, Held, f.done.Status)
			require.Equal(t, DebitAccepted, f.done.Debit)
			require.Empty(t, f.done.Send)
		})
	}
}

func TestDeliverDoesNotSendWhenFreshDecisionExpiresBeforeDispatch(t *testing.T) {
	f := newFixture(t)
	w := f.worker(t)
	var sendDecision bool
	var samples int
	f.change = func(e Effect, _ *Snapshot) error {
		sendDecision = e == Send
		return nil
	}
	w.now = func() time.Time {
		if sendDecision {
			samples++
			if samples == 2 {
				return f.time.Add(maxTransit)
			}
		}
		return f.time
	}
	require.NoError(t, w.Deliver(t.Context(), f.work))
	require.Equal(t, []string{"claim", "intent:debit", "read:debit", "debit", "intent:send", "read:send", "finish"}, f.calls)
	require.Equal(t, Disposition{Status: Held, Debit: DebitAccepted, Reason: string(AdmissionUnavailable)}, f.done)
}

func TestDeliverCommitsAmbiguityInsteadOfRepeatingEffects(t *testing.T) {
	for _, tc := range []struct {
		where string
		want  Disposition
	}{
		{"debit", Disposition{Status: Held, Debit: DebitUnknown, Reason: "debit_unknown"}},
		{"send", Disposition{Status: Held, Debit: DebitAccepted, Send: SendUnknown, Reason: "send_unknown"}},
	} {
		t.Run(tc.where, func(t *testing.T) {
			f := newFixture(t)
			f.failAt = tc.where
			w := f.worker(t)
			require.NoError(t, w.Deliver(t.Context(), f.work))
			require.Equal(t, tc.want, f.done)
			if tc.where == "debit" {
				require.NotContains(t, f.calls, "intent:send")
			}
			f.calls = nil
			require.NoError(t, w.Deliver(t.Context(), f.work))
			require.Equal(t, []string{"claim"}, f.calls)
		})
	}
}

func TestDeliverHoldsTheKnownDebitWhenSendIntentCannotBeConfirmed(t *testing.T) {
	for _, canHold := range []bool{true, false} {
		f := newFixture(t)
		f.failAt, f.failFinish = "intent:send", !canHold
		err := f.worker(t).Deliver(t.Context(), f.work)
		require.Equal(t, []string{"claim", "intent:debit", "read:debit", "debit", "intent:send", "finish"}, f.calls)
		if canHold {
			require.NoError(t, err)
			require.Equal(t, Disposition{Held, DebitAccepted, "", sendIntentUnconfirmed}, f.done)
		} else {
			require.ErrorIs(t, err, ErrRetry)
			require.Empty(t, f.done.Status)
		}
	}
}

func TestDeliverCanRecordAnAcceptedReplyAfterCancellation(t *testing.T) {
	f := newFixture(t)
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	f.cancelOnSend = cancel
	require.NoError(t, f.worker(t).Deliver(ctx, f.work))
	require.ErrorIs(t, ctx.Err(), context.Canceled)
	require.Equal(t, Disposition{Delivered, DebitAccepted, SendAccepted, "send_accepted"}, f.done)
}

func TestDeliverStoreFailureLeavesWorkUnacknowledged(t *testing.T) {
	for _, where := range []string{"claim", "intent:debit", "finish"} {
		t.Run(where, func(t *testing.T) {
			f := newFixture(t)
			f.failAt = where
			w := f.worker(t)
			require.ErrorIs(t, w.Deliver(t.Context(), f.work), ErrRetry)
			require.Empty(t, f.done.Status)
			if where != "finish" {
				require.NotContains(t, f.calls, "send")
			}
			if where == "claim" || where == "intent:debit" {
				require.NotContains(t, f.calls, "debit")
			}
			if where != "claim" {
				f.calls = nil
				f.failAt = ""
				require.ErrorIs(t, w.Deliver(t.Context(), f.work), ErrRetry, "do not steal an unresolved claim")
				require.Equal(t, []string{"claim"}, f.calls)
			}
		})
	}
}

func TestDeliverRequiresExplicitFreshBoundCommercialGrant(t *testing.T) {
	for _, tc := range []struct {
		name   string
		change func(*Snapshot)
		status Status
	}{
		{"trial with unlimited grant", func(s *Snapshot) { s.State = Trial }, Suppressed},
		{"paid-looking billing category", func(s *Snapshot) { s.State = "PAID" }, Held},
		{"future start", func(s *Snapshot) { s.StartsAt = s.ObservedAt.Add(time.Minute) }, Suppressed},
		{"zero grant", func(s *Snapshot) { *s.Grant = 0 }, Suppressed},
		{"absent grant", func(s *Snapshot) { s.Grant = nil }, Suppressed},
		{"invalid grant", func(s *Snapshot) { *s.Grant = -2 }, Held},
		{"other instance", func(s *Snapshot) { s.Instance = uuid.New() }, Held},
		{"other vendor", func(s *Snapshot) { s.VendorOrganization = uuid.New() }, Held},
		{"other operation", func(s *Snapshot) { s.Effect = Send }, Held},
		{"missing assignment", func(s *Snapshot) { s.AssignmentID = uuid.Nil }, Held},
		{"old response", func(s *Snapshot) { s.ObservedAt = s.ObservedAt.Add(-time.Minute) }, Held},
		{"clock skew", func(s *Snapshot) { s.ObservedAt = s.ObservedAt.Add(time.Minute) }, Held},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newFixture(t)
			f.change = func(_ Effect, s *Snapshot) error { tc.change(s); return nil }
			require.NoError(t, f.worker(t).Deliver(t.Context(), f.work))
			require.Equal(t, tc.status, f.done.Status)
			require.Equal(t, []string{"claim", "intent:debit", "read:debit", "finish"}, f.calls)
		})
	}
}

func TestDeliverSkipsLegacyProcessedWithoutInterpretingOutcome(t *testing.T) {
	f := newFixture(t)
	f.claimed = true
	f.done.Status = LegacyProcessed
	require.NoError(t, f.worker(t).Deliver(t.Context(), f.work))
	require.Equal(t, []string{"claim"}, f.calls)
}

func TestDeliverRejectsMismatchedLegacyOrganizationBeforeClaim(t *testing.T) {
	f := newFixture(t)
	f.work.InboxOrganization = "urn:uuid:" + f.work.Organization.String()
	require.ErrorIs(t, f.worker(t).Deliver(t.Context(), f.work), ErrInvalidWork)
	require.Empty(t, f.calls)
}

func TestDeliverRejectsUnretainableEnvelopeWithoutAck(t *testing.T) {
	f := newFixture(t)
	f.work.Envelope = make([]byte, maxEnvelopeSize+1)
	require.ErrorIs(t, f.worker(t).Deliver(t.Context(), f.work), ErrInvalidWork)
	require.Empty(t, f.calls)
}
