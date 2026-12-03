package delivery

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hkdf"
	"crypto/hmac"
	"crypto/sha256"
	"errors"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrNewWorkDenied      = errors.New("webhook work has no current fenced admission")
	ErrJournalConflict    = errors.New("webhook journal identity or state conflict")
	ErrJournalActive      = errors.New("webhook attempt already active; outcome may be unknown")
	ErrJournalFull        = errors.New("webhook journal capacity exhausted")
	ErrJournalUnavailable = errors.New("dedicated SaaS webhook journal unavailable or misbound")
)

type journalDB interface {
	BeginTx(context.Context, pgx.TxOptions) (pgx.Tx, error)
}

// PostgresJournal uses only its dedicated SaaS connection pool; context is
// never used to select a connection or reuse a transaction from another store.
type PostgresJournal struct {
	db         journalDB
	database   string
	store      uuid.UUID
	generation uuid.UUID
	seal       cipher.AEAD
	keyTag     [sha256.Size]byte
	matchKey   []byte
}

var _ Journal = (*PostgresJournal)(nil)

// PostgresConfig must come from trusted server configuration, not the event
// or Core's connection configuration. Store and Generation are independently
// provisioned pins for the dedicated database and fenced writer generation.
// EvidenceKey is a dedicated, uniformly random AES-256 key (not a password).
// Pool must have been parsed by pgxpool with an explicit SaaS destination.
type PostgresConfig struct {
	Pool        *pgxpool.Config
	Store       uuid.UUID
	Generation  uuid.UUID
	EvidenceKey []byte
}

// OpenPostgresJournal constructs a journal without preparing schema or opening
// the fence. Call closePool on shutdown. The store pin is checked on every
// operation; pool construction is not a readiness check.
func OpenPostgresJournal(ctx context.Context, config PostgresConfig) (j *PostgresJournal, closePool func(), err error) {
	j, err = newPostgresJournal(config)
	if err != nil {
		return nil, nil, err
	}
	poolConfig := config.Pool.Copy()
	if poolConfig.ConnConfig.RuntimeParams == nil {
		poolConfig.ConnConfig.RuntimeParams = make(map[string]string)
	}
	poolConfig.ConnConfig.RuntimeParams["search_path"] = "pg_catalog"
	poolConfig.ConnConfig.RuntimeParams["synchronous_commit"] = "on"
	pool, err := pgxpool.NewWithConfig(ctx, poolConfig)
	if err != nil {
		return nil, nil, ErrJournalUnavailable
	}
	j.db = pool
	return j, pool.Close, nil
}

func newPostgresJournal(config PostgresConfig) (*PostgresJournal, error) {
	if config.Pool == nil || config.Pool.ConnConfig == nil || config.Pool.MaxConns < 1 ||
		strings.TrimSpace(config.Pool.ConnConfig.Database) == "" || config.Store == uuid.Nil ||
		config.Generation == uuid.Nil || len(config.EvidenceKey) != 32 {
		return nil, ErrJournalUnavailable
	}
	block, err := aes.NewCipher(config.EvidenceKey)
	if err != nil {
		return nil, ErrJournalUnavailable
	}
	seal, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil, ErrJournalUnavailable
	}
	matchKey, err := hkdf.Key(sha256.New, config.EvidenceKey, nil, "kaiten/ee/delivery/envelope-match/v1", 32)
	if err != nil {
		return nil, ErrJournalUnavailable
	}
	return &PostgresJournal{
		database: config.Pool.ConnConfig.Database, store: config.Store, generation: config.Generation,
		seal: seal, keyTag: sha256.Sum256(config.EvidenceKey), matchKey: matchKey,
	}, nil
}

func (j *PostgresJournal) transaction(ctx context.Context, run func(pgx.Tx, bool) error) error {
	if j == nil || j.db == nil {
		return ErrJournalUnavailable
	}
	// The singleton row lock also serializes capacity reservations with claims.
	// Read committed matters: a waiter reads the winner's newly committed row
	// in the next statement. No lock is held during authority or effect calls.
	err := pgx.BeginTxFunc(ctx, j.db, pgx.TxOptions{IsoLevel: pgx.ReadCommitted}, func(tx pgx.Tx) error {
		var open bool
		if err := tx.QueryRow(ctx, lockControlSQL, j.database, j.store, j.keyTag[:], j.generation).Scan(&open); err != nil {
			return ErrJournalUnavailable
		}
		return run(tx, open)
	})
	switch err {
	case nil, ErrNewWorkDenied, ErrJournalConflict, ErrJournalActive, ErrJournalFull:
		return err
	default:
		// Do not surface SQL, connection details, or row evidence in errors.
		return ErrJournalUnavailable
	}
}

func (j *PostgresJournal) Claim(ctx context.Context, work Work) (Claim, error) {
	if !work.valid() {
		return Claim{}, ErrInvalidWork
	}
	var claim Claim
	err := j.transaction(ctx, func(tx pgx.Tx, open bool) error {
		mac := hmac.New(sha256.New, j.matchKey)
		_, _ = mac.Write(work.Envelope)
		evidenceTag := mac.Sum(nil)
		key := []any{work.InboxOrganization, Source, work.MessageID}
		identity := append(key, work.VendorOrganization, work.Instance, work.Deployment, work.Entitlement, work.ProviderApp)

		var matches bool
		var recorded Status
		switch err := tx.QueryRow(ctx, findAttemptSQL, append(identity, evidenceTag)...).Scan(&matches, &recorded); {
		case err == nil:
			if !matches {
				return ErrJournalConflict
			}
			switch recorded {
			case Delivered, Suppressed, Held:
				claim.Recorded = recorded
				return nil
			default:
				return ErrJournalActive
			}
		case !errors.Is(err, pgx.ErrNoRows):
			return err
		}

		var processed bool
		if err := tx.QueryRow(ctx, legacyProcessedSQL, key...).Scan(&processed); err != nil {
			return err
		}
		if processed {
			claim.Recorded = LegacyProcessed
			return nil
		}
		if !open {
			return ErrNewWorkDenied
		}
		// Admission is separately owner-written, keyed to the exact CDC identity
		// and server-owned binding. No part of Work can nominate a generation
		// or certify that the old consumer never started it.
		var admitted bool
		if err := tx.QueryRow(ctx, admitSQL, append(identity, j.generation)...).Scan(&admitted); err != nil {
			return err
		}
		if !admitted {
			return ErrNewWorkDenied
		}
		size := len(work.Envelope) + j.seal.Overhead()
		tag, err := tx.Exec(ctx, reserveSQL, size)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return ErrJournalFull
		}
		attempt, err := uuid.NewRandom()
		if err != nil {
			return err
		}
		sealed := j.seal.Seal(nil, nil, work.Envelope, attempt[:])
		if err := tx.QueryRow(ctx, insertAttemptSQL, append(identity, evidenceTag, j.generation, attempt, sealed)...).Scan(&claim.Attempt); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrJournalConflict // also roll back the reservation
			}
			return err
		}
		if claim.Attempt != attempt {
			return ErrJournalConflict
		}
		return nil
	})
	if err != nil {
		return Claim{}, err // a lost commit reply never grants a winning claim
	}
	return claim, nil
}

func (j *PostgresJournal) Intent(ctx context.Context, attempt uuid.UUID, effect Effect, debit DebitResult) error {
	if attempt == uuid.Nil {
		return ErrInvalidWork
	}
	var query string
	switch {
	case effect == Debit && debit == "":
		query = debitIntentSQL
	case effect == Send && (debit == DebitAccepted || debit == DebitSoftOveruse):
		query = sendIntentSQL
	default:
		return ErrInvalidWork
	}
	return j.transaction(ctx, func(tx pgx.Tx, open bool) error {
		if !open {
			return ErrNewWorkDenied
		}
		args := []any{attempt, j.generation}
		if effect == Send {
			args = append(args, debit)
		}
		tag, err := tx.Exec(ctx, query, args...)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return ErrJournalConflict // a repeated intent does not authorize another effect
		}
		return nil
	})
}

func (j *PostgresJournal) Finish(ctx context.Context, attempt uuid.UUID, result Disposition) error {
	stage, debit, valid := finishFrom(result)
	if attempt == uuid.Nil || !valid {
		return ErrInvalidWork
	}
	// Closing admission stops new intents, not recording a reply to a
	// previously committed intent. The store pin and the row's exact
	// generation, phase and previous debit still have to match.
	return j.transaction(ctx, func(tx pgx.Tx, _ bool) error {
		var org, message string
		if err := tx.QueryRow(ctx, finishSQL, attempt, j.generation, stage, debit,
			result.Status, result.Debit, result.Send, result.Reason).Scan(&org, &message); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrJournalConflict
			}
			return err
		}
		if result.Status == Held {
			return nil // held is journal-only, not a legacy terminal marker
		}
		tag, err := tx.Exec(ctx, markProcessedSQL, org, Source, message)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return ErrJournalConflict // legacy writer/drift; do not commit an inconsistent finish
		}
		return nil
	})
}

// finishFrom accepts only Worker dispositions attainable from the corresponding
// committed intent and exact prior debit. No provider error strings are stored.
func finishFrom(d Disposition) (stage string, debit DebitResult, valid bool) {
	if d.Debit == DebitAccepted || d.Debit == DebitSoftOveruse {
		if d == (Disposition{Held, d.Debit, "", sendIntentUnconfirmed}) {
			return "debit_intent", "", true
		}
		switch d {
		case Disposition{Delivered, d.Debit, SendAccepted, "send_accepted"},
			Disposition{Held, d.Debit, SendRefused, "send_refused"},
			Disposition{Held, d.Debit, SendUnknown, "send_unknown"},
			Disposition{Held, d.Debit, "", string(AdmissionIneligible)},
			Disposition{Held, d.Debit, "", string(AdmissionUnavailable)}:
			return "send_intent", d.Debit, true
		}
	}
	switch d {
	case Disposition{Suppressed, "", "", string(AdmissionIneligible)},
		Disposition{Suppressed, DebitRefused, "", "debit_refused"},
		Disposition{Held, "", "", string(AdmissionUnavailable)},
		Disposition{Held, DebitUnknown, "", "debit_unknown"}:
		return "debit_intent", "", true
	}
	return "", "", false
}
