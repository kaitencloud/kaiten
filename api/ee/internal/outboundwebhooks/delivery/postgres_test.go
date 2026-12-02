package delivery

import (
	"bytes"
	"context"
	"errors"
	"io"
	"reflect"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/require"
)

// Script the actual journal's pgx transaction boundary, without a server. The
// tests exercise handling of SQL results, not PostgreSQL locking/durability.
type sqlStep struct {
	query string
	apply func([]any, []any) error
}

type sqlScript struct {
	pgx.Tx             // unexpected pgx.Tx methods are not implemented by the script
	t                  *testing.T
	steps              []sqlStep
	commitErr          error
	commits, rollbacks int
}

func (s *sqlScript) BeginTx(_ context.Context, opts pgx.TxOptions) (pgx.Tx, error) {
	require.Equal(s.t, pgx.ReadCommitted, opts.IsoLevel)
	return s, nil
}

func (s *sqlScript) Commit(context.Context) error {
	s.commits++
	require.Empty(s.t, s.steps)
	return s.commitErr
}

func (s *sqlScript) Rollback(context.Context) error {
	require.Empty(s.t, s.steps)
	s.rollbacks++
	return pgx.ErrTxClosed
}

type fakeRow func(...any) error

func (f fakeRow) Scan(d ...any) error { return f(d...) }

func (s *sqlScript) take(query string) sqlStep {
	s.t.Helper()
	require.NotEmpty(s.t, s.steps, "unplanned SQL: %s", query)
	step := s.steps[0]
	s.steps = s.steps[1:]
	require.Equal(s.t, step.query, query)
	return step
}

func (s *sqlScript) QueryRow(_ context.Context, query string, args ...any) pgx.Row {
	step := s.take(query)
	return fakeRow(func(dest ...any) error { return step.apply(args, dest) })
}

func (s *sqlScript) Exec(_ context.Context, query string, args ...any) (pgconn.CommandTag, error) {
	step := s.take(query)
	var tag pgconn.CommandTag
	err := step.apply(args, []any{&tag})
	return tag, err
}

func result(query string, values ...any) sqlStep {
	return sqlStep{query, func(_ []any, dest []any) error {
		for i, v := range values {
			if err, ok := v.(error); ok {
				return err
			}
			reflect.ValueOf(dest[i]).Elem().Set(reflect.ValueOf(v))
		}
		return nil
	}}
}

func journalTest(t *testing.T) (*PostgresJournal, *sqlScript, Work) {
	t.Helper()
	cfg, err := pgxpool.ParseConfig("postgres://journal@127.0.0.1/saas_test") // parse only
	require.NoError(t, err)
	j, err := newPostgresJournal(PostgresConfig{cfg, uuid.New(), uuid.New(), bytes.Repeat([]byte{3}, 32)})
	require.NoError(t, err)
	s := &sqlScript{t: t}
	j.db = s
	return j, s, newFixture(t).work
}

func TestClaimDeniesWithoutPositiveProof(t *testing.T) {
	notFound := result(findAttemptSQL, pgx.ErrNoRows)
	miss := result(legacyProcessedSQL, false)
	open := result(lockControlSQL, true)
	for _, tc := range []struct {
		name     string
		steps    []sqlStep
		recorded Status
		err      error
	}{
		{"wrong or missing store", []sqlStep{result(lockControlSQL, pgx.ErrNoRows)}, "", ErrJournalUnavailable},
		{"legacy processed can mean drop", []sqlStep{result(lockControlSQL, false), notFound, result(legacyProcessedSQL, true)}, LegacyProcessed, nil},
		{"matching held even when closed", []sqlStep{result(lockControlSQL, false), result(findAttemptSQL, true, Held)}, Held, nil},
		{"matching delivered", []sqlStep{open, result(findAttemptSQL, true, Delivered)}, Delivered, nil},
		{"binding or evidence conflict cannot fall through to inbox", []sqlStep{open, result(findAttemptSQL, false, Delivered)}, "", ErrJournalConflict},
		{"active no takeover", []sqlStep{open, result(findAttemptSQL, true, Status("send_intent"))}, "", ErrJournalActive},
		{"closed generation", []sqlStep{result(lockControlSQL, false), notFound, miss}, "", ErrNewWorkDenied},
		{"no exact owner attestation", []sqlStep{open, notFound, miss, result(admitSQL, false)}, "", ErrNewWorkDenied},
		{"legacy store unavailable", []sqlStep{open, notFound, result(legacyProcessedSQL, io.ErrUnexpectedEOF)}, "", ErrJournalUnavailable},
		{"capacity exhausted", []sqlStep{open, notFound, miss, result(admitSQL, true), result(reserveSQL, pgconn.NewCommandTag("UPDATE 0"))}, "", ErrJournalFull},
		{"lost insert race", []sqlStep{open, notFound, miss, result(admitSQL, true), result(reserveSQL, pgconn.NewCommandTag("UPDATE 1")), result(insertAttemptSQL, pgx.ErrNoRows)}, "", ErrJournalConflict},
	} {
		t.Run(tc.name, func(t *testing.T) {
			j, s, w := journalTest(t)
			s.steps = tc.steps
			got, err := j.Claim(t.Context(), w)
			require.ErrorIs(t, err, tc.err)
			require.Equal(t, Claim{Recorded: tc.recorded}, got)
			if tc.err == nil {
				require.Equal(t, 1, s.commits)
			} else {
				require.Zero(t, s.commits)
				require.Positive(t, s.rollbacks)
			}
		})
	}
}

func TestOnlyCommittedInsertReturnsStableAttempt(t *testing.T) {
	for _, commitErr := range []error{nil, errors.New("lost commit reply: do not expose")} {
		j, s, w := journalTest(t)
		var winner uuid.UUID
		identity := []any{w.InboxOrganization, Source, w.MessageID, w.VendorOrganization, w.Instance,
			w.Deployment, w.Entitlement, w.ProviderApp}
		s.steps = []sqlStep{
			{lockControlSQL, func(args, dest []any) error {
				require.Equal(t, []any{j.database, j.store, j.keyTag[:], j.generation}, args)
				*dest[0].(*bool) = true
				return nil
			}},
			result(findAttemptSQL, pgx.ErrNoRows), result(legacyProcessedSQL, false),
			{admitSQL, func(args, dest []any) error {
				require.Equal(t, append(identity, j.generation), args)
				*dest[0].(*bool) = true
				return nil
			}},
			{reserveSQL, func(args, dest []any) error {
				require.Equal(t, []any{len(w.Envelope) + 28}, args)
				*dest[0].(*pgconn.CommandTag) = pgconn.NewCommandTag("UPDATE 1")
				return nil
			}},
			{insertAttemptSQL, func(args, dest []any) error {
				require.Equal(t, identity, args[:8])
				winner = args[10].(uuid.UUID)
				require.NotEqual(t, uuid.Nil, winner)
				require.Equal(t, j.generation, args[9])
				sealed := args[11].([]byte)
				evidence, err := j.seal.Open(nil, nil, sealed, winner[:])
				require.NoError(t, err)
				require.Equal(t, w.Envelope, evidence)
				wrong := uuid.New()
				_, err = j.seal.Open(nil, nil, sealed, wrong[:])
				require.Error(t, err)
				*dest[0].(*uuid.UUID) = winner
				return nil
			}},
		}
		s.commitErr = commitErr
		got, err := j.Claim(t.Context(), w)
		require.Equal(t, 1, s.commits)
		if commitErr == nil {
			require.NoError(t, err)
			require.Equal(t, Claim{Attempt: winner}, got)
		} else {
			require.Equal(t, ErrJournalUnavailable, err)
			require.Zero(t, got)
		}
	}
}

func TestIntentAndFinishCompareAndCommit(t *testing.T) {
	for _, tc := range []struct {
		name   string
		steps  []sqlStep
		effect Effect
		debit  DebitResult
		d      Disposition
		err    error
	}{
		{name: "no repeat intent", effect: Debit, steps: []sqlStep{result(debitIntentSQL, pgconn.NewCommandTag("UPDATE 0"))}, err: ErrJournalConflict},
		{name: "send requires known debit", effect: Send, debit: DebitUnknown, err: ErrInvalidWork},
		{name: "send records exact debit", effect: Send, debit: DebitSoftOveruse, steps: []sqlStep{
			{sendIntentSQL, func(args, dest []any) error {
				require.Equal(t, DebitSoftOveruse, args[2])
				*dest[0].(*pgconn.CommandTag) = pgconn.NewCommandTag("UPDATE 1")
				return nil
			}},
		}},
		{name: "wrong prior state", d: Disposition{Delivered, DebitAccepted, SendAccepted, "send_accepted"}, steps: []sqlStep{result(finishSQL, pgx.ErrNoRows)}, err: ErrJournalConflict},
		{name: "terminal with inbox", d: Disposition{Suppressed, DebitRefused, "", "debit_refused"}, steps: []sqlStep{result(finishSQL, "org", "evt"), result(markProcessedSQL, pgconn.NewCommandTag("INSERT 0 1"))}},
		{name: "inbox conflict rolls back finish", d: Disposition{Delivered, DebitAccepted, SendAccepted, "send_accepted"}, steps: []sqlStep{result(finishSQL, "org", "evt"), result(markProcessedSQL, pgconn.NewCommandTag("INSERT 0 0"))}, err: ErrJournalConflict},
		{name: "hold retains known debit and skips legacy marker", d: Disposition{Held, DebitAccepted, "", string(AdmissionUnavailable)}, steps: []sqlStep{
			{finishSQL, func(args, dest []any) error {
				require.Equal(t, []any{"send_intent", DebitAccepted, Held, DebitAccepted, SendResult(""), string(AdmissionUnavailable)}, args[2:])
				*dest[0].(*string), *dest[1].(*string) = "org", "evt"
				return nil
			}},
		}},
		{name: "legacy result cannot be written by finish", d: Disposition{Status: LegacyProcessed}, err: ErrInvalidWork},
	} {
		t.Run(tc.name, func(t *testing.T) {
			attempt := uuid.New()
			j, s, _ := journalTest(t)
			if tc.err != ErrInvalidWork {
				s.steps = append([]sqlStep{result(lockControlSQL, true)}, tc.steps...)
			}
			var err error
			if tc.effect != "" {
				err = j.Intent(t.Context(), attempt, tc.effect, tc.debit)
			} else {
				err = j.Finish(t.Context(), attempt, tc.d)
			}
			require.ErrorIs(t, err, tc.err)
			if tc.err == nil {
				require.Equal(t, 1, s.commits)
			} else {
				require.Zero(t, s.commits)
			}
		})
	}
	j, s, _ := journalTest(t)
	s.steps = []sqlStep{result(lockControlSQL, false)}
	require.ErrorIs(t, j.Intent(t.Context(), uuid.New(), Send, DebitAccepted), ErrNewWorkDenied)
	require.Zero(t, s.commits)
}

func TestClosedGenerationStillRecordsTheExactCommittedIntent(t *testing.T) {
	for _, tc := range []struct {
		name  string
		d     Disposition
		phase string
		debit DebitResult
		inbox bool
	}{
		{"accepted send", Disposition{Delivered, DebitAccepted, SendAccepted, "send_accepted"}, "send_intent", DebitAccepted, true},
		{"debited but no confirmed send intent", Disposition{Held, DebitAccepted, "", sendIntentUnconfirmed}, "debit_intent", "", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			j, s, _ := journalTest(t)
			attempt := uuid.New()
			s.steps = []sqlStep{result(lockControlSQL, false), {finishSQL, func(args, dest []any) error {
				require.Equal(t, []any{attempt, j.generation, tc.phase, tc.debit, tc.d.Status, tc.d.Debit, tc.d.Send, tc.d.Reason}, args)
				*dest[0].(*string), *dest[1].(*string) = "org", "evt"
				return nil
			}}}
			if tc.inbox {
				s.steps = append(s.steps, result(markProcessedSQL, pgconn.NewCommandTag("INSERT 0 1")))
			}
			require.NoError(t, j.Finish(t.Context(), attempt, tc.d))
			require.Equal(t, 1, s.commits)
		})
	}
	j, s, _ := journalTest(t)
	s.steps = []sqlStep{result(lockControlSQL, false), result(finishSQL, pgx.ErrNoRows)}
	require.ErrorIs(t, j.Finish(t.Context(), uuid.New(), Disposition{Held, DebitAccepted, "", sendIntentUnconfirmed}), ErrJournalConflict)
	require.Zero(t, s.commits)
}
