package delivery

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

type resendContextKey struct{}

type resendFixture struct {
	t                       *testing.T
	req                     ResendRequest
	target                  ResendTarget
	attempt                 uuid.UUID
	now                     time.Time
	steps                   []string
	authorizations          int
	denialAt                int
	targetChange            bool
	resolverErr             error
	claimErr, beginErr      error
	checkErr, queueErr      error
	finishErr               error
	check, queued, recorded ResendOutcome
	committed               ResendOutcome
	commercial              CommercialState
}

func (f *resendFixture) AuthorizeResend(ctx context.Context, req ResendRequest) (ResendTarget, error) {
	f.steps = append(f.steps, "actor")
	require.Equal(f.t, f.req, req)
	require.Equal(f.t, "synthetic bearer", ctx.Value(resendContextKey{}))
	_, ok := ctx.Deadline()
	require.True(f.t, ok)
	f.authorizations++
	if f.authorizations == f.denialAt {
		return ResendTarget{}, f.resolverErr
	}
	target := f.target
	if f.targetChange && f.authorizations == 2 {
		target.Endpoint = "ep_replacement"
	}
	return target, nil
}

func (f *resendFixture) ClaimResend(ctx context.Context, req ResendRequest, target ResendTarget) (uuid.UUID, ResendOutcome, error) {
	require.Nil(f.t, ctx.Value(resendContextKey{}))
	f.steps = append(f.steps, "claim")
	require.Equal(f.t, f.req, req)
	require.Equal(f.t, f.target, target)
	return f.attempt, f.recorded, f.claimErr
}

func (f *resendFixture) BeginResend(ctx context.Context, attempt uuid.UUID) error {
	require.Nil(f.t, ctx.Value(resendContextKey{}))
	f.steps = append(f.steps, "intent")
	require.Equal(f.t, f.attempt, attempt)
	return f.beginErr
}

func (f *resendFixture) CheckResend(ctx context.Context, target ResendTarget) (ResendOutcome, error) {
	require.Nil(f.t, ctx.Value(resendContextKey{}))
	f.steps = append(f.steps, "history")
	require.Equal(f.t, f.target, target)
	return f.check, f.checkErr
}

func (f *resendFixture) Read(ctx context.Context, binding Binding, purpose Effect) (Snapshot, error) {
	require.Nil(f.t, ctx.Value(resendContextKey{}))
	f.steps = append(f.steps, "admission")
	require.Equal(f.t, f.target.Binding, binding)
	require.Equal(f.t, ManualResend, purpose)
	allowed := int64(3)
	return Snapshot{Binding: f.target.Binding, Effect: purpose, State: f.commercial,
		AssignmentID: uuid.New(), Revision: 1, ObservedAt: f.now,
		StartsAt: f.now.Add(-time.Hour), EndsAt: f.now.Add(time.Hour), Grant: &allowed}, nil
}

func (f *resendFixture) QueueResend(ctx context.Context, target ResendTarget, attempt uuid.UUID) (ResendOutcome, error) {
	require.Nil(f.t, ctx.Value(resendContextKey{}))
	f.steps = append(f.steps, "queue")
	_, ok := ctx.Deadline()
	require.True(f.t, ok)
	require.Equal(f.t, f.target, target)
	require.Equal(f.t, f.attempt, attempt)
	return f.queued, f.queueErr
}

func (f *resendFixture) FinishResend(ctx context.Context, attempt uuid.UUID, phase ResendPhase, outcome ResendOutcome) error {
	if f.authorizations == 2 {
		require.Equal(f.t, ResendIntent, phase)
	} else {
		require.Equal(f.t, ResendClaimed, phase)
	}
	require.Nil(f.t, ctx.Value(resendContextKey{}))
	f.steps = append(f.steps, "finish")
	_, ok := ctx.Deadline()
	require.True(f.t, ok)
	require.Equal(f.t, f.attempt, attempt)
	if f.finishErr == nil {
		f.committed = outcome
	}
	return f.finishErr
}

func TestManualResendOrderingAndUncertainOutcomes(t *testing.T) {
	const acceptedFlow = "actor claim history intent actor admission queue finish"
	for _, tc := range []struct {
		name, steps string
		configure   func(*resendFixture)
		outcome     ResendOutcome
		wantErr     error
	}{
		{"valid request", acceptedFlow, nil, ResendQueued, nil},
		{"known 429", acceptedFlow, func(f *resendFixture) { f.queued = ResendRateLimited }, ResendRateLimited, nil},
		{"lost provider reply", acceptedFlow, func(f *resendFixture) { f.queueErr = context.DeadlineExceeded }, ResendHeld, nil},
		{"unknown provider status", acceptedFlow, func(f *resendFixture) { f.queued = "other" }, ResendHeld, nil},
		{"accepted but not recorded", acceptedFlow, func(f *resendFixture) { f.finishErr = context.DeadlineExceeded }, "", ErrResendIndeterminate},
		{"missing explicit request ID", "", func(f *resendFixture) { f.req.RequestID = uuid.Nil }, "", ErrInvalidWork},
		{"current actor denied", "actor", func(f *resendFixture) { f.denialAt, f.resolverErr = 1, ErrResendNotAuthorized }, "", ErrResendNotAuthorized},
		{"resolver detail not exposed", "actor", func(f *resendFixture) { f.denialAt, f.resolverErr = 1, errors.New("private") }, "", ErrResendUnavailable},
		{"matching completed request", "actor claim", func(f *resendFixture) { f.attempt, f.recorded = uuid.Nil, ResendQueued }, ResendQueued, nil},
		{"matching uncertain request", "actor claim", func(f *resendFixture) { f.attempt, f.recorded = uuid.Nil, ResendHeld }, ResendHeld, nil},
		{"new ID blocked on same delivery", "actor claim", func(f *resendFixture) { f.claimErr = ErrJournalActive }, "", ErrResendIndeterminate},
		{"cannot point at delivery from another endpoint", "actor claim history finish", func(f *resendFixture) { f.check = ResendNotDelivered }, ResendNotDelivered, nil},
		{"payload expired", "actor claim history finish", func(f *resendFixture) { f.check = ResendNoPayload }, ResendNoPayload, nil},
		{"wrong organization from resolver", "actor", func(f *resendFixture) { f.target.Organization = uuid.New() }, "", ErrResendUnavailable},
		{"provider lookup outage", "actor claim history finish", func(f *resendFixture) { f.checkErr = context.DeadlineExceeded }, ResendPrecheckUnavailable, nil},
		{"role revoked during lookup", "actor claim history intent actor finish", func(f *resendFixture) { f.denialAt, f.resolverErr = 2, ErrResendNotAuthorized }, ResendPrecheckUnavailable, nil},
		{"destination replaced during lookup", "actor claim history intent actor finish", func(f *resendFixture) { f.targetChange = true }, ResendPrecheckUnavailable, nil},
		{"no confirmed intent", "actor claim history intent", func(f *resendFixture) { f.beginErr = ErrJournalUnavailable }, "", ErrResendIndeterminate},
		{"fresh commercial denial", "actor claim history intent actor admission finish", func(f *resendFixture) { f.commercial = Trial }, ResendIneligible, nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := &resendFixture{t: t, now: time.Now(), attempt: uuid.New(),
				req:    ResendRequest{uuid.New(), uuid.New(), uuid.New(), "endpoint_alias", "message_alias"},
				target: ResendTarget{Binding: Binding{uuid.New(), uuid.New(), uuid.New(), uuid.New(), "app_fixture"}, Endpoint: "ep_fixture", Message: "msg_fixture"},
				queued: ResendQueued, commercial: CommercialActive}
			f.target.Organization = f.req.Organization
			if tc.configure != nil {
				tc.configure(f)
			}
			worker, err := NewResender(f, f, f, f)
			require.NoError(t, err)
			worker.now = func() time.Time { return f.now }
			ctx := context.WithValue(t.Context(), resendContextKey{}, "synthetic bearer")
			outcome, err := worker.Resend(ctx, f.req)
			require.ErrorIs(t, err, tc.wantErr)
			require.Equal(t, tc.outcome, outcome)
			require.Equal(t, tc.steps, strings.Join(f.steps, " "))
			if len(f.steps) > 0 && f.steps[len(f.steps)-1] == "finish" && tc.wantErr == nil {
				require.Equal(t, tc.outcome, f.committed)
			} else {
				require.Empty(t, f.committed)
			}
		})
	}
}
