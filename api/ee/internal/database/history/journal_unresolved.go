package history

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const MaxUnresolvedJournalRows = 100

// UnresolvedJournalItem is the minimal operator locator, not evidence or a
// permit to resolve this attempt. No tenant, actor, provider or envelope leaves
// the database in this projection.
type UnresolvedJournalItem struct {
	Kind      string    `json:"kind"`
	AttemptID uuid.UUID `json:"attemptId"`
	Phase     string    `json:"phase"`
	ClaimedAt time.Time `json:"claimedAt"`
}

const unresolvedJournalSQL = `
SELECT kind, attempt_id, phase, claimed_at
FROM (
    SELECT 'initial'::text AS kind, attempt_id, state AS phase, claimed_at
    FROM kaiten_ee_delivery.attempt
    WHERE state IN ('claimed', 'debit_intent', 'send_intent', 'held')
    UNION ALL
    SELECT 'resend'::text, attempt_id, CASE WHEN outcome = 'held' THEN 'held' ELSE phase END, claimed_at
    FROM kaiten_ee_delivery.resend_attempt
    WHERE outcome IN ('', 'held')
) AS unresolved
ORDER BY claimed_at, kind, attempt_id
LIMIT $1`

// ReadUnresolvedJournal returns only the oldest bounded set in a prepared,
// pinned read-only snapshot. An empty set does not prove all old effects were
// captured. This operation never decrypts evidence, mutates, or redrives work.
func ReadUnresolvedJournal(ctx context.Context, dsn, database string, store uuid.UUID, limit int) ([]UnresolvedJournalItem, error) {
	if limit < 1 || limit > MaxUnresolvedJournalRows {
		return nil, errors.New("invalid unresolved webhook journal limit")
	}
	var items []UnresolvedJournalItem
	err := connectPrepared(ctx, dsn, database, store, func(ctx context.Context, tx pgx.Tx) error {
		var err error
		items, err = readUnresolved(ctx, tx, limit)
		return err
	})
	if err != nil {
		return nil, err
	}
	return items, nil
}

func readUnresolved(ctx context.Context, tx pgx.Tx, limit int) ([]UnresolvedJournalItem, error) {
	rows, err := tx.Query(ctx, unresolvedJournalSQL, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]UnresolvedJournalItem, 0, limit)
	for rows.Next() {
		var item UnresolvedJournalItem
		if err := rows.Scan(&item.Kind, &item.AttemptID, &item.Phase, &item.ClaimedAt); err != nil {
			return nil, err
		}
		if item.AttemptID == uuid.Nil || item.ClaimedAt.IsZero() || !validUnresolvedPhase(item.Kind, item.Phase) || len(items) == limit {
			return nil, errPreparedUnavailable
		}
		item.ClaimedAt = item.ClaimedAt.UTC()
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return items, nil
}

func validUnresolvedPhase(kind, phase string) bool {
	switch kind {
	case "initial":
		return phase == "claimed" || phase == "debit_intent" || phase == "send_intent" || phase == "held"
	case "resend":
		return phase == "claimed" || phase == "intent" || phase == "held"
	default:
		return false
	}
}
