package delivery

import (
	"errors"
	"os"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/stretchr/testify/require"
)

func resendJournalFixture(t *testing.T) (*PostgresJournal, *sqlScript, ResendRequest, ResendTarget) {
	t.Helper()
	j, s, work := journalTest(t)
	req := ResendRequest{work.Organization, uuid.New(), uuid.New(), "webhook-alias", "message-alias"}
	target := ResendTarget{work.Binding, work.Organization, "endpoint-id", "message-id"}
	return j, s, req, target
}

func TestResendClaimRejectsInvalidWorkBeforeSQL(t *testing.T) {
	for _, mutate := range []func(*ResendRequest, *ResendTarget){
		func(r *ResendRequest, _ *ResendTarget) { r.RequestID = uuid.Nil },
		func(r *ResendRequest, _ *ResendTarget) { r.Actor = uuid.Nil },
		func(r *ResendRequest, _ *ResendTarget) { r.Endpoint = "" },
		func(r *ResendRequest, _ *ResendTarget) { r.Message = "bad\x00id" },
		func(_ *ResendRequest, target *ResendTarget) { target.Organization = uuid.New() },
		func(_ *ResendRequest, target *ResendTarget) { target.Entitlement = uuid.Nil },
		func(_ *ResendRequest, target *ResendTarget) { target.ProviderApp = strings.Repeat("a", 256) },
		func(_ *ResendRequest, target *ResendTarget) { target.Endpoint = "" },
		func(_ *ResendRequest, target *ResendTarget) { target.Message = "\xff" },
	} {
		j, _, req, target := resendJournalFixture(t)
		j.db = nil
		mutate(&req, &target)
		attempt, recorded, err := j.ClaimResend(t.Context(), req, target)
		require.ErrorIs(t, err, ErrInvalidWork)
		require.Zero(t, attempt)
		require.Empty(t, recorded)
	}
}

func TestResendClaimFencesAndReplays(t *testing.T) {
	open, closed := result(lockControlSQL, true), result(lockControlSQL, false)
	miss := result(findResendSQL, pgx.ErrNoRows)
	clear := result(pendingResendSQL, false)
	attested := result(admitResendSQL, true)
	for _, tc := range []struct {
		name     string
		steps    []sqlStep
		recorded ResendOutcome
		err      error
	}{
		{"wrong store or key", []sqlStep{result(lockControlSQL, pgx.ErrNoRows)}, "", ErrJournalUnavailable},
		{"closed no new claim", []sqlStep{closed, miss}, "", ErrNewWorkDenied},
		{"closed exact prior outcome", []sqlStep{closed, result(findResendSQL, true, ResendIntent, ResendQueued)}, ResendQueued, nil},
		{"closed exact held outcome", []sqlStep{closed, result(findResendSQL, true, ResendIntent, ResendHeld)}, ResendHeld, nil},
		{"known provider 429 is not a hold", []sqlStep{open, result(findResendSQL, true, ResendIntent, ResendRateLimited)}, ResendRateLimited, nil},
		{"denial is not acceptance", []sqlStep{open, result(findResendSQL, true, ResendIntent, ResendIneligible)}, ResendIneligible, nil},
		{"request ID match without exact snapshot", []sqlStep{open, result(findResendSQL, false, ResendIntent, ResendQueued)}, "", ErrJournalConflict},
		{"invalid stored acceptance phase", []sqlStep{open, result(findResendSQL, true, ResendClaimed, ResendQueued)}, "", ErrJournalConflict},
		{"active no takeover", []sqlStep{open, result(findResendSQL, true, ResendClaimed, ResendOutcome(""))}, "", ErrJournalActive},
		{"unknown intent no repeat", []sqlStep{open, result(findResendSQL, true, ResendIntent, ResendOutcome(""))}, "", ErrJournalActive},
		{"legacy hold or other pending request wins over eligibility", []sqlStep{open, miss, result(pendingResendSQL, true)}, "", ErrJournalActive},
		{"pending query failure", []sqlStep{open, miss, result(pendingResendSQL, errors.New("private"))}, "", ErrJournalUnavailable},
		{"no owner attestation even with no pending or prior journal rows", []sqlStep{open, miss, clear, result(admitResendSQL, false)}, "", ErrNewWorkDenied},
		{"missing or exhausted separate budget", []sqlStep{open, miss, clear, attested, result(reserveResendSQL, pgconn.NewCommandTag("UPDATE 0"))}, "", ErrJournalFull},
		{"insert conflict rolls back reservation", []sqlStep{open, miss, clear, attested, result(reserveResendSQL, pgconn.NewCommandTag("UPDATE 1")), result(insertResendSQL, pgx.ErrNoRows)}, "", ErrJournalConflict},
	} {
		t.Run(tc.name, func(t *testing.T) {
			j, s, req, target := resendJournalFixture(t)
			s.steps = tc.steps
			attempt, recorded, err := j.ClaimResend(t.Context(), req, target)
			require.ErrorIs(t, err, tc.err)
			require.Equal(t, tc.recorded, recorded)
			require.Zero(t, attempt)
			if tc.err != nil {
				require.Zero(t, s.commits)
				require.Positive(t, s.rollbacks)
			} else {
				require.Equal(t, 1, s.commits)
			}
		})
	}
}

func TestResendOnlyCommittedWinnerGetsStableID(t *testing.T) {
	for _, commitErr := range []error{nil, errors.New("lost commit reply: private details")} {
		j, s, req, target := resendJournalFixture(t)
		identity := []any{req.RequestID, req.Organization, req.Actor, req.Endpoint, req.Message,
			target.VendorOrganization, target.Instance, target.Deployment, target.Entitlement,
			target.ProviderApp, target.Endpoint, target.Message}
		var winner uuid.UUID
		s.steps = []sqlStep{
			{lockControlSQL, func(args, dest []any) error {
				require.Equal(t, []any{j.database, j.store, j.keyTag[:], j.generation}, args)
				*dest[0].(*bool) = true
				return nil
			}},
			{findResendSQL, func(args, _ []any) error {
				require.Equal(t, identity, args)
				return pgx.ErrNoRows
			}},
			{pendingResendSQL, func(args, dest []any) error {
				require.Equal(t, []any{target.ProviderApp, target.Endpoint, target.Message, req.Organization, req.Endpoint, req.Message}, args)
				*dest[0].(*bool) = false
				return nil
			}},
			{admitResendSQL, func(args, dest []any) error {
				require.Equal(t, append(identity, j.generation), args)
				*dest[0].(*bool) = true
				return nil
			}},
			result(reserveResendSQL, pgconn.NewCommandTag("UPDATE 1")),
			{insertResendSQL, func(args, dest []any) error {
				require.Len(t, args, 14)
				require.Equal(t, append(identity, j.generation), args[:13])
				winner = args[13].(uuid.UUID)
				require.NotEqual(t, uuid.Nil, winner)
				*dest[0].(*uuid.UUID) = winner
				return nil
			}},
		}
		s.commitErr = commitErr
		attempt, recorded, err := j.ClaimResend(t.Context(), req, target)
		require.Empty(t, recorded)
		require.Equal(t, 1, s.commits)
		if commitErr == nil {
			require.NoError(t, err)
			require.Equal(t, winner, attempt)
		} else {
			require.ErrorIs(t, err, ErrJournalUnavailable)
			require.Zero(t, attempt)
		}
	}
}

func TestResendPendingScopeSurvivesKeyActorAliasAndGenerationChanges(t *testing.T) {
	j, s, req, previous := resendJournalFixture(t)
	j.generation = uuid.New()
	req.RequestID, req.Actor = uuid.New(), uuid.New()
	req.Endpoint, req.Message = "other-endpoint-alias", "other-message-alias"
	current := previous
	current.Entitlement, current.Deployment = uuid.New(), uuid.New()
	s.steps = []sqlStep{
		result(lockControlSQL, true), result(findResendSQL, pgx.ErrNoRows),
		{pendingResendSQL, func(args, dest []any) error {
			require.Equal(t, []any{previous.ProviderApp, previous.Endpoint, previous.Message,
				req.Organization, req.Endpoint, req.Message}, args)
			*dest[0].(*bool) = true // unresolved older canonical scope; no admission or reservation SQL
			return nil
		}},
	}
	attempt, recorded, err := j.ClaimResend(t.Context(), req, current)
	require.ErrorIs(t, err, ErrJournalActive)
	require.Zero(t, attempt)
	require.Empty(t, recorded)
	require.Zero(t, s.commits)
}

func TestResendIntentAndFinishCompareExactGenerationAndPhase(t *testing.T) {
	lost := errors.New("lost commit reply")
	for _, tc := range []struct {
		name      string
		open      bool
		phase     ResendPhase // empty means BeginResend
		outcome   ResendOutcome
		updated   bool
		commitErr error
		want      error
	}{
		{name: "closed generation cannot begin", want: ErrNewWorkDenied},
		{name: "commit one intent", open: true, updated: true},
		{name: "repeat, stale generation or legacy hold cannot begin", open: true, want: ErrJournalConflict},
		{name: "unconfirmed intent", open: true, updated: true, commitErr: lost, want: ErrJournalUnavailable},
		{name: "exact old intent finishes closed", phase: ResendIntent, outcome: ResendQueued, updated: true},
		{name: "timeout held, never recorded as queued", phase: ResendIntent, outcome: ResendHeld, updated: true},
		{name: "record no-effect lookup result", phase: ResendClaimed, outcome: ResendNoPayload, updated: true},
		{name: "wrong generation, phase, or repeated finish", open: true, phase: ResendIntent, outcome: ResendQueued, want: ErrJournalConflict},
		{name: "lost finish reply", phase: ResendIntent, outcome: ResendQueued, updated: true, commitErr: lost, want: ErrJournalUnavailable},
		{name: "queue acceptance requires intent", phase: ResendClaimed, outcome: ResendQueued, want: ErrInvalidWork},
		{name: "held provider effect requires intent", phase: ResendClaimed, outcome: ResendHeld, want: ErrInvalidWork},
		{name: "false authority phase", phase: ResendClaimed, outcome: ResendIneligible, want: ErrInvalidWork},
		{name: "invalid phase", phase: "done", outcome: ResendQueued, want: ErrInvalidWork},
		{name: "unclassified outcome", phase: ResendIntent, outcome: "private payload", want: ErrInvalidWork},
		{name: "lookup-only outcome requires claimed", phase: ResendIntent, outcome: ResendWebhookNotFound, want: ErrInvalidWork},
	} {
		t.Run(tc.name, func(t *testing.T) {
			j, s, _, _ := resendJournalFixture(t)
			attempt := uuid.New()
			args := []any{attempt, j.generation}
			query := beginResendSQL
			if tc.phase != "" {
				query = finishResendSQL
				args = append(args, tc.phase, tc.outcome)
			}
			if tc.want != ErrInvalidWork {
				s.steps = []sqlStep{result(lockControlSQL, tc.open)}
				if tc.want != ErrNewWorkDenied {
					s.steps = append(s.steps, sqlStep{query, func(got, dest []any) error {
						require.Equal(t, args, got)
						tag := "UPDATE 0"
						if tc.updated {
							tag = "UPDATE 1"
						}
						*dest[0].(*pgconn.CommandTag) = pgconn.NewCommandTag(tag)
						return nil
					}})
				}
			}
			s.commitErr = tc.commitErr
			if tc.phase == "" {
				require.ErrorIs(t, j.BeginResend(t.Context(), attempt), tc.want)
			} else {
				require.ErrorIs(t, j.FinishResend(t.Context(), attempt, tc.phase, tc.outcome), tc.want)
			}
			if tc.updated {
				require.Equal(t, 1, s.commits)
			} else {
				require.Zero(t, s.commits)
			}
		})
	}
}

func TestResendSQLScopeAndFenceShape(t *testing.T) {
	sql, err := os.ReadFile("../../database/history/preparation/00005_create_webhook_resend_journal.sql")
	require.NoError(t, err)
	ddl := strings.Join(strings.Fields(string(sql)), " ")
	for _, constraint := range []string{
		"request_id uuid PRIMARY KEY", "attempt_id uuid NOT NULL UNIQUE",
		"PRIMARY KEY (request_id, writer_generation)", "PRIMARY KEY (provider_app, endpoint_id, message_id)",
		"CREATE UNIQUE INDEX resend_attempt_pending_delivery ON kaiten_ee_delivery.resend_attempt (provider_app, endpoint_id, message_id) WHERE " + resendPendingSQL,
		"CREATE UNIQUE INDEX resend_attempt_pending_alias ON kaiten_ee_delivery.resend_attempt (organization_id, request_endpoint, request_message) WHERE " + resendPendingSQL,
		"CHECK ((phase = 'intent') = (intent_at IS NOT NULL))", "CHECK ((outcome = '') = (finished_at IS NULL))",
	} {
		require.Contains(t, ddl, constraint)
	}
	for _, forbidden := range []string{"INSERT INTO", "ALTER TABLE", "IF NOT EXISTS", "DROP ", "+goose Down", "inbox_events"} {
		require.NotContains(t, ddl, forbidden)
	}
	for _, query := range []string{findResendSQL, admitResendSQL} {
		for _, match := range []string{"request_id = $1", "organization_id = $2", "actor_id = $3", "request_endpoint = $4", "request_message = $5",
			"vendor_organization_id = $6", "instance_id = $7", "deployment_id = $8", "entitlement_id = $9", "provider_app = $10", "endpoint_id = $11", "message_id = $12"} {
			require.Contains(t, query, match)
		}
	}
	require.NotContains(t, findResendSQL, "writer_generation")
	require.Contains(t, admitResendSQL, "writer_generation = $13")
	require.Contains(t, pendingResendSQL, "h.provider_app = $1 AND h.endpoint_id = $2 AND h.message_id = $3")
	require.Contains(t, pendingResendSQL, "a.provider_app = $1 AND a.endpoint_id = $2 AND a.message_id = $3")
	require.Contains(t, pendingResendSQL, "a.organization_id = $4 AND a.request_endpoint = $5 AND a.request_message = $6")
	require.Contains(t, pendingResendSQL, resendPendingSQL)
	require.Contains(t, pendingResendSQL, "resend_legacy_hold")
	for _, forbidden := range []string{"writer_generation", "actor_id", "deadline", "claimed_at", "entitlement_id"} {
		require.NotContains(t, pendingResendSQL, forbidden)
	}
	require.Contains(t, reserveResendSQL, "resend_budget")
	require.Contains(t, reserveResendSQL, "reserved_rows < max_rows")
	require.Contains(t, beginResendSQL, "WHERE attempt_id = $1 AND writer_generation = $2 AND phase = 'claimed' AND outcome = ''")
	require.Contains(t, finishResendSQL, "WHERE attempt_id = $1 AND writer_generation = $2 AND phase = $3 AND outcome = ''")
}
