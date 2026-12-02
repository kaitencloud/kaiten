package history

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"
)

type statusDB struct {
	t  *testing.T
	tx *statusTx
}

func (db statusDB) BeginTx(_ context.Context, options pgx.TxOptions) (pgx.Tx, error) {
	require.Equal(db.t, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, options)
	return db.tx, nil
}

type statusRow func([]any) error

func (f statusRow) Scan(dst ...any) error { return f(dst) }

type statusTx struct {
	pgx.Tx                     // Unexpected operations are not implemented by this double.
	t                          *testing.T
	store                      uuid.UUID
	pinErr, readErr, commitErr error
	attemptedRead              bool
	commits                    int
	unknownPhase               bool
	oldest                     time.Time
}

func (tx *statusTx) QueryRow(_ context.Context, sql string, args ...any) pgx.Row {
	return statusRow(func(dst []any) error {
		switch sql {
		case journalStatusControlSQL:
			require.Contains(tx.t, sql, "pg_catalog.current_database()::text = $1 AND store_id = $2")
			require.NotContains(tx.t, sql, "FOR UPDATE")
			require.Equal(tx.t, []any{"fixture_saas", tx.store}, args)
			if tx.pinErr != nil {
				return tx.pinErr
			}
			*dst[0].(*bool) = true
			*dst[1].(*int64), *dst[2].(*int64) = 11, 20
			*dst[3].(*int64), *dst[4].(*int64) = 1100, 4096
		case journalStatusAttemptsSQL:
			tx.attemptedRead = true
			require.Empty(tx.t, args)
			if tx.readErr != nil {
				return tx.readErr
			}
			for i, n := range []int64{10, 1, 1, 1, 2, 4, 1} {
				*dst[i].(*int64) = n
			}
			if tx.unknownPhase {
				*dst[0].(*int64) = 11
			}
			*dst[7].(**time.Time) = &tx.oldest
		default:
			tx.t.Fatalf("unexpected SQL in read-only transaction: %s", sql)
		}
		return nil
	})
}

func (tx *statusTx) Commit(context.Context) error {
	tx.commits++
	return tx.commitErr
}
func (tx *statusTx) Rollback(context.Context) error { return nil }

func TestInspectJournalOnlyReturnsCompletePinnedSummary(t *testing.T) {
	for _, tc := range []struct {
		name                       string
		pinErr, readErr, commitErr error
		unknownPhase               bool
		attemptedRead              bool
		commits                    int
	}{
		{name: "ready for read only", attemptedRead: true, commits: 1},
		{name: "incorrect pin or absent row", pinErr: pgx.ErrNoRows},
		{name: "attempt relation missing", readErr: errors.New("private PostgreSQL details"), attemptedRead: true},
		{name: "unknown phase treated as drift", unknownPhase: true, attemptedRead: true},
		{name: "snapshot commit fails", commitErr: errors.New("private PostgreSQL details"), attemptedRead: true, commits: 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			fixture := &statusTx{t: t, store: uuid.New(), pinErr: tc.pinErr, readErr: tc.readErr, commitErr: tc.commitErr,
				unknownPhase: tc.unknownPhase, oldest: time.Date(2026, 12, 1, 15, 0, 0, 0, time.FixedZone("fixture", 3600))}
			got, err := inspectJournal(t.Context(), statusDB{t, fixture}, "fixture_saas", fixture.store)
			require.Equal(t, tc.attemptedRead, fixture.attemptedRead)
			require.Equal(t, tc.commits, fixture.commits)
			if tc.pinErr != nil || tc.readErr != nil || tc.commitErr != nil || tc.unknownPhase {
				require.Equal(t, ErrJournalStatusUnavailable, err)
				require.Zero(t, got)
				return
			}
			require.NoError(t, err)
			utc := fixture.oldest.UTC()
			require.Equal(t, JournalStatus{GenerationOpen: true, ReservedRows: 11, MaxRows: 20, ReservedEvidenceBytes: 1100,
				MaxEvidenceBytes: 4096, Claimed: 1, DebitIntent: 1, SendIntent: 1, Held: 2, Delivered: 4,
				Suppressed: 1, OldestUnresolvedAt: &utc}, got)
		})
	}
}
