package history

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"
)

func TestUnresolvedOnlyReadsBoundedRowsAfterPreparedPinsAndHistory(t *testing.T) {
	claimed := time.Date(2026, 12, 1, 17, 0, 0, 0, time.FixedZone("fixture", 3600))
	first := UnresolvedJournalItem{Kind: "initial", AttemptID: uuid.New(), Phase: "debit_intent", ClaimedAt: claimed}
	second := UnresolvedJournalItem{Kind: "resend", AttemptID: uuid.New(), Phase: "held", ClaimedAt: claimed.Add(time.Second)}
	for _, tc := range []struct {
		name, calls string
		mutate      func(*preparedFixture)
		wantErr     error
	}{
		{name: "pinned snapshot", calls: "begin database catalog pin ledger unresolved commit"},
		{name: "wrong pin", mutate: func(f *preparedFixture) { f.pinned = false }, calls: "begin database catalog pin rollback", wantErr: errPreparedStore},
		{name: "incomplete legacy history", mutate: func(f *preparedFixture) { f.history = f.history[:3] }, calls: "begin database catalog pin ledger rollback", wantErr: errPreparedHistory},
		{name: "unexpected phase", mutate: func(f *preparedFixture) { f.unresolved[0].Phase = "delivered" }, calls: "begin database catalog pin ledger unresolved rollback", wantErr: errPreparedUnavailable},
		{name: "unbounded driver result", mutate: func(f *preparedFixture) { f.unresolved = append(f.unresolved, first) }, calls: "begin database catalog pin ledger unresolved rollback", wantErr: errPreparedUnavailable},
		{name: "unconfirmed snapshot", mutate: func(f *preparedFixture) { f.commitErr = errors.New("private driver detail") }, calls: "begin database catalog pin ledger unresolved commit", wantErr: errPreparedUnavailable},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newPreparedFixture(t)
			f.unresolved = []UnresolvedJournalItem{first, second}
			if tc.mutate != nil {
				tc.mutate(f)
			}
			var items []UnresolvedJournalItem
			err := inspectPreparedWith(t.Context(), f, fixtureDatabase, fixtureStore, func(ctx context.Context, tx pgx.Tx) error {
				var err error
				items, err = readUnresolved(ctx, tx, 2)
				return err
			})
			require.ErrorIs(t, err, tc.wantErr)
			require.Equal(t, tc.calls, strings.Join(f.calls, " "))
			if err == nil {
				want := []UnresolvedJournalItem{first, second}
				for i := range want {
					want[i].ClaimedAt = want[i].ClaimedAt.UTC()
				}
				require.Equal(t, want, items)
			}
		})
	}
}
