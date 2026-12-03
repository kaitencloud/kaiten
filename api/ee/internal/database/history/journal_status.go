package history

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/kaitencloud/kaiten/api/ee/internal/database/saasdb"
)

var ErrJournalStatusUnavailable = errors.New("SaaS webhook journal summary unavailable; verify the scoped inspection role, store pin and candidate schema")

// JournalStatus has no per-tenant data, attempt references, key tags or
// evidence. GenerationOpen reports only the owner-controlled DB field; it is
// not a deployment readiness, drain or admission check.
type JournalStatus struct {
	GenerationOpen        bool       `json:"generationOpen"`
	ReservedRows          int64      `json:"reservedRows"`
	MaxRows               int64      `json:"maxRows"`
	ReservedEvidenceBytes int64      `json:"reservedEvidenceBytes"`
	MaxEvidenceBytes      int64      `json:"maxEvidenceBytes"`
	Claimed               int64      `json:"claimed"`
	DebitIntent           int64      `json:"debitIntent"`
	SendIntent            int64      `json:"sendIntent"`
	Held                  int64      `json:"held"`
	Delivered             int64      `json:"delivered"`
	Suppressed            int64      `json:"suppressed"`
	OldestUnresolvedAt    *time.Time `json:"oldestUnresolvedAt"`
}

const journalStatusControlSQL = `
SELECT writer_generation IS NOT NULL, reserved_rows, max_rows,
       reserved_evidence_bytes, max_evidence_bytes
FROM kaiten_ee_delivery.control
WHERE singleton AND pg_catalog.current_database()::text = $1 AND store_id = $2`

const journalStatusAttemptsSQL = `
SELECT count(*),
       count(*) FILTER (WHERE state = 'claimed'),
       count(*) FILTER (WHERE state = 'debit_intent'),
       count(*) FILTER (WHERE state = 'send_intent'),
       count(*) FILTER (WHERE state = 'held'),
       count(*) FILTER (WHERE state = 'delivered'),
       count(*) FILTER (WHERE state = 'suppressed'),
       min(claimed_at) FILTER (WHERE state IN ('claimed', 'debit_intent', 'send_intent', 'held'))
FROM kaiten_ee_delivery.attempt`

// ReadJournalStatus inspects a prepared candidate with a different inspection
// DSN. It is never called by serve or legacy migrate up/status/version. It
// does not provision the schema or grant access to attempt evidence.
func ReadJournalStatus(ctx context.Context, dsn string, store uuid.UUID) (JournalStatus, error) {
	if store == uuid.Nil {
		return JournalStatus{}, ErrJournalStatusUnavailable
	}
	cfg, err := saasdb.ParseConnConfig(dsn)
	if err != nil {
		return JournalStatus{}, err
	}
	if cfg.RuntimeParams == nil {
		cfg.RuntimeParams = make(map[string]string)
	}
	cfg.RuntimeParams["search_path"] = "pg_catalog"
	cfg.RuntimeParams["default_transaction_read_only"] = "on"
	cfg.RuntimeParams["statement_timeout"] = "5000"
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	conn, err := pgx.ConnectConfig(ctx, cfg)
	if err != nil {
		return JournalStatus{}, ErrJournalStatusUnavailable
	}
	defer closeConnection(ctx, conn)
	return inspectJournal(ctx, conn, cfg.Database, store)
}

type journalStatusDB interface {
	BeginTx(context.Context, pgx.TxOptions) (pgx.Tx, error)
}

func inspectJournal(ctx context.Context, db journalStatusDB, database string, store uuid.UUID) (JournalStatus, error) {
	var result JournalStatus
	err := pgx.BeginTxFunc(ctx, db, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		// Read the pin first. Do not scan attempts on missing/wrong pin, or
		// classify a missing candidate schema as a healthy empty journal.
		if err := tx.QueryRow(ctx, journalStatusControlSQL, database, store).Scan(&result.GenerationOpen,
			&result.ReservedRows, &result.MaxRows, &result.ReservedEvidenceBytes, &result.MaxEvidenceBytes); err != nil {
			return err
		}
		var total int64
		if err := tx.QueryRow(ctx, journalStatusAttemptsSQL).Scan(&total, &result.Claimed, &result.DebitIntent, &result.SendIntent,
			&result.Held, &result.Delivered, &result.Suppressed, &result.OldestUnresolvedAt); err != nil {
			return err
		}
		unresolved := result.Claimed + result.DebitIntent + result.SendIntent + result.Held
		if total != unresolved+result.Delivered+result.Suppressed || total > result.ReservedRows ||
			result.ReservedRows < 0 || result.MaxRows <= 0 || result.ReservedRows > result.MaxRows ||
			result.ReservedEvidenceBytes < 0 || result.MaxEvidenceBytes <= 0 || result.ReservedEvidenceBytes > result.MaxEvidenceBytes ||
			(unresolved == 0) != (result.OldestUnresolvedAt == nil) {
			return ErrJournalStatusUnavailable
		}
		if result.OldestUnresolvedAt != nil {
			utc := result.OldestUnresolvedAt.UTC()
			result.OldestUnresolvedAt = &utc
		}
		return nil
	})
	if err != nil {
		// Never print the DSN, schema/driver error detail or a partial result.
		return JournalStatus{}, ErrJournalStatusUnavailable
	}
	return result, nil
}
