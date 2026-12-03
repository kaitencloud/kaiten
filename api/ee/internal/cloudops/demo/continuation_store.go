package demo

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/kaitencloud/kaiten/api/pkg/externalid"
)

var (
	errSeedNotPrepared     = errors.New("demo seed requires a prepared virgin organization")
	errSeedFence           = errors.New("demo seed continuation fence did not match")
	errSeedClaimUnknown    = errors.New("demo seed claim was not confirmed")
	errSeedDispatchUnknown = errors.New("demo seed dispatch was not confirmed")
)

// The SQL here targets the unregistered testdata/continuation.sql candidate.
// Its preparation row is a prerequisite, not evidence that legacy writers
// actually stopped. Nothing in this package can create or rotate that row.
const claimSeedContinuationSQL = `
UPDATE public.demo_seed_continuation AS c
SET actor_id = $3, attempt_id = $4, valid_until = $5, claimed_at = statement_timestamp()
WHERE c.external_organization_id = $1 AND c.organization_id = $2
  AND c.attempt_id IS NULL AND c.prepared_until >= $5 AND clock_timestamp() < $5
  AND NOT EXISTS (SELECT 1 FROM public.demo_seed_run AS r WHERE r.external_organization_id = c.external_organization_id)
RETURNING generation_id, claimed_at`

const insertSeedProjectionSQL = `
INSERT INTO public.demo_seed_run (external_organization_id, status, started_at)
VALUES ($1, 'running', $2)
ON CONFLICT (external_organization_id) DO NOTHING`

const inspectSeedProjectionSQL = `
SELECT status, entities IS NOT NULL AS owned
FROM public.demo_seed_run WHERE external_organization_id = $1`

// Both dispatch and every subsequent read match the complete receipt. The
// v3 check detects drift; only the companion row supplies a generation fence.
const seedContinuationMatchSQL = `
c.external_organization_id = $1 AND c.organization_id = $2 AND c.actor_id = $3
AND c.attempt_id = $4 AND c.generation_id = $5 AND c.valid_until = $6
AND clock_timestamp() < c.valid_until
AND EXISTS (
    SELECT 1 FROM public.demo_seed_run AS r
    WHERE r.external_organization_id = c.external_organization_id
      AND r.status = 'running' AND r.started_at = c.claimed_at
      AND r.finished_at IS NULL AND r.entities IS NULL
)`

const takeSeedDispatchSQL = `
UPDATE public.demo_seed_continuation AS c SET dispatched_at = statement_timestamp()
WHERE c.dispatched_at IS NULL AND ` + seedContinuationMatchSQL

const currentSeedDispatchSQL = `
SELECT 1::int FROM public.demo_seed_continuation AS c
WHERE c.dispatched_at IS NOT NULL AND ` + seedContinuationMatchSQL

type seedContinuationDB interface {
	queryer
	Begin(context.Context) (pgx.Tx, error)
	Exec(context.Context, string, ...any) (pgconn.CommandTag, error)
}

// No exported constructor or serving registration. The supplied DB must be
// bound to the retained SaaS store, never the Core store.
type seedContinuationStore struct{ db seedContinuationDB }

func validSeedRequest(req SeedStartRequest, now time.Time) bool {
	return req.Actor != uuid.Nil && req.ExternalOrg != "" && req.Organization == externalid.DeriveOrganizationID(req.ExternalOrg) &&
		req.LatestEnd.After(now) && !req.LatestEnd.After(now.Add(maxSeedClaimLifetime)) &&
		req.LatestEnd.Equal(req.LatestEnd.Truncate(time.Microsecond))
}

func validSeedReceipt(receipt SeedStartReceipt, now time.Time) bool {
	return validSeedRequest(receipt.Request, now) && receipt.Attempt != uuid.Nil && receipt.Generation != uuid.Nil &&
		receipt.ValidUntil.Equal(receipt.Request.LatestEnd)
}

// claimSeed is persistence only, not SeedStarter. A serving adapter has to
// reauthorize the exact human and sandbox before opening this transaction.
func (s *seedContinuationStore) claimSeed(ctx context.Context, req SeedStartRequest) (SeedStartReceipt, error) {
	if !validSeedRequest(req, time.Now()) {
		return SeedStartReceipt{}, ErrSeedDenied
	}
	if s.db == nil || ctx.Err() != nil {
		return SeedStartReceipt{}, errSeedClaimUnknown
	}
	ctx, cancel := context.WithDeadline(seedContext{ctx}, req.LatestEnd)
	defer cancel()
	attempt, err := uuid.NewRandom()
	if err != nil {
		return SeedStartReceipt{}, errSeedClaimUnknown
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return SeedStartReceipt{}, errSeedClaimUnknown
	}
	closed := false
	defer func() {
		if !closed {
			// Clean up an uncommitted transaction even if the request expired.
			cleanup, cancel := context.WithTimeout(context.Background(), 2*time.Second)
			defer cancel()
			_ = tx.Rollback(cleanup)
		}
	}()
	var generation uuid.UUID
	var claimedAt time.Time
	err = tx.QueryRow(ctx, claimSeedContinuationSQL, req.ExternalOrg, req.Organization, req.Actor, attempt, req.LatestEnd).
		Scan(&generation, &claimedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return SeedStartReceipt{}, seedClaimConflict(ctx, tx, req.ExternalOrg)
	}
	if err != nil || generation == uuid.Nil || claimedAt.IsZero() || !claimedAt.Before(req.LatestEnd) {
		return SeedStartReceipt{}, errSeedClaimUnknown
	}
	tag, err := tx.Exec(ctx, insertSeedProjectionSQL, req.ExternalOrg, claimedAt)
	if err != nil || ctx.Err() != nil {
		return SeedStartReceipt{}, errSeedClaimUnknown
	}
	if tag.RowsAffected() == 0 {
		return SeedStartReceipt{}, seedClaimConflict(ctx, tx, req.ExternalOrg)
	}
	if tag.RowsAffected() != 1 {
		return SeedStartReceipt{}, errSeedClaimUnknown
	}
	// pgx closes the transaction on Commit including on error. A lost commit
	// reply is not proof of rollback, and is never converted to a receipt.
	err = tx.Commit(ctx)
	closed = true
	if err != nil || ctx.Err() != nil || !time.Now().Before(req.LatestEnd) {
		return SeedStartReceipt{}, errSeedClaimUnknown
	}
	return SeedStartReceipt{Request: req, Attempt: attempt, Generation: generation, ValidUntil: req.LatestEnd}, nil
}

func seedClaimConflict(ctx context.Context, tx pgx.Tx, externalOrg string) error {
	var status string
	var owned bool
	err := tx.QueryRow(ctx, inspectSeedProjectionSQL, externalOrg).Scan(&status, &owned)
	switch {
	case ctx.Err() != nil:
		return errSeedClaimUnknown
	case errors.Is(err, pgx.ErrNoRows):
		return errSeedNotPrepared
	case err != nil:
		return errSeedClaimUnknown
	case owned:
		return ErrSeedAlreadyOwned
	case status == "running":
		return ErrSeedAlreadyRunning
	default:
		// Failed/finished v3 rows, even without entities, are not virgin.
		return errSeedNotPrepared
	}
}

func seedReceiptArgs(r SeedStartReceipt) []any {
	return []any{r.Request.ExternalOrg, r.Request.Organization, r.Request.Actor, r.Attempt, r.Generation, r.ValidUntil}
}

func (s *seedContinuationStore) takeSeedDispatch(ctx context.Context, r SeedStartReceipt) error {
	if s.db == nil || !validSeedReceipt(r, time.Now()) || ctx.Err() != nil {
		return errSeedFence
	}
	ctx, cancel := context.WithDeadline(seedContext{ctx}, r.ValidUntil)
	defer cancel()
	// Exec is an autocommit statement; no domain work on an unconfirmed reply.
	tag, err := s.db.Exec(ctx, takeSeedDispatchSQL, seedReceiptArgs(r)...)
	if err != nil || ctx.Err() != nil || !time.Now().Before(r.ValidUntil) || tag.RowsAffected() > 1 {
		return errSeedDispatchUnknown
	}
	if tag.RowsAffected() != 1 {
		return errSeedFence
	}
	return nil
}

func (s *seedContinuationStore) currentSeedDispatch(ctx context.Context, r SeedStartReceipt) error {
	if s.db == nil || !validSeedReceipt(r, time.Now()) || ctx.Err() != nil {
		return errSeedFence
	}
	ctx, cancel := context.WithDeadline(seedContext{ctx}, r.ValidUntil)
	defer cancel()
	var found int32
	if err := s.db.QueryRow(ctx, currentSeedDispatchSQL, seedReceiptArgs(r)...).Scan(&found); err != nil || found != 1 || ctx.Err() != nil || !time.Now().Before(r.ValidUntil) {
		return errSeedFence
	}
	return nil
}
