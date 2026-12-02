// Package inbox is the incoming-side counterpart to the CDC/outbox event
// feed this service consumes over Dapr pub/sub from kaiten's outbox_events
// table (see internal/modules/outboundwebhooks/delivery): a record that a
// given message from a given source has already been processed, so a consumer
// facing at-least-once delivery can recognise a duplicate and skip
// reprocessing it.
//
// Mirrors kaiten/api's own internal/infrastructure/inbox
// (kaitencloud/kaiten#236), including its sqlc-generated query layer.
package inbox

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/sqlc"
)

// Message identifies one incoming message to be checked/recorded against
// the inbox_events dedup key.
type Message struct {
	// OrganizationID is kaiten's own organization id, carried verbatim from
	// the CDC event -- stored as text, not parsed/validated, same as every
	// other consumer of this event feed treats it.
	OrganizationID string
	// Source identifies which pipeline/consumer this message came from
	// (e.g. "debezium:outbox_events:webhook-delivery"), so two different
	// consumers of the same CDC topic don't collide on each other's dedup
	// state for the same event id.
	Source string
	// MessageID is the source's own id for the message (the CDC event id).
	MessageID string
}

// Store records and checks inbox message processing against saas-api's own
// database.
type Store struct {
	pool    *pgxpool.Pool
	queries *sqlc.Queries
}

// New creates an inbox Store.
func New(pool *pgxpool.Pool) *Store {
	return &Store{pool: pool, queries: sqlc.New(pool)}
}

// Checkpoint evaluates an independently named step only if its marker does
// not yet exist. It records a true result and commits before releasing the
// event lock. False results are not cached. The caller must use an idempotent
// operation in decide, and must not perform effects that rely on this marker
// until Checkpoint succeeds.
func (s *Store) Checkpoint(ctx context.Context, message Message, decide func() bool) (bool, error) {
	key := fmt.Sprintf("saas-inbox-checkpoint:%q:%q:%q", message.OrganizationID, message.Source, message.MessageID)
	var remembered bool
	// The read after the lock must see the previous owner's commit even if the
	// DB changes its default transaction isolation level.
	err := pgx.BeginTxFunc(ctx, s.pool, pgx.TxOptions{IsoLevel: pgx.ReadCommitted}, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1, 0))", key); err != nil {
			return fmt.Errorf("lock inbox checkpoint: %w", err)
		}
		locked := &Store{queries: sqlc.New(tx)}
		var err error
		remembered, err = locked.AlreadyProcessed(ctx, message)
		if err != nil || remembered {
			return err
		}
		if !decide() {
			return nil
		}
		_, err = locked.MarkProcessed(ctx, message)
		remembered = err == nil
		return err
	})
	return remembered && err == nil, err
}

// AlreadyProcessed reports whether message has already been processed by
// this source, meaning the caller should skip it as a duplicate delivery.
//
// It is the read half of the pair: consumers check here *before* doing the
// work the message describes and call MarkProcessed only *after* it
// succeeded. Recording it first is what turns an at-least-once feed into a
// lossy one -- a crash or a failed downstream call in between leaves the
// inbox saying "done" for work that never happened, and the redelivery then
// skips it as a duplicate.
//
// Two concurrent deliveries of the same message can both pass this check and
// both do the work; that is deliberate and harmless, because every consumer
// of this feed writes to an idempotent target. Losing the work is not.
func (s *Store) AlreadyProcessed(ctx context.Context, message Message) (bool, error) {
	return s.queries.IsInboxEventProcessed(ctx, sqlc.IsInboxEventProcessedParams{
		OrganizationID: message.OrganizationID,
		Source:         message.Source,
		MessageID:      message.MessageID,
	})
}

// MarkProcessed records that message has been processed, and must be called
// only once that processing actually succeeded -- see AlreadyProcessed. It
// returns true if this call recorded it, or false if a concurrent delivery
// recorded it first, which the caller can ignore: the work is done either
// way.
func (s *Store) MarkProcessed(ctx context.Context, message Message) (bool, error) {
	_, err := s.queries.MarkInboxEventProcessed(ctx, sqlc.MarkInboxEventProcessedParams{
		OrganizationID: message.OrganizationID,
		Source:         message.Source,
		MessageID:      message.MessageID,
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return false, nil
		}
		return false, err
	}

	return true, nil
}
