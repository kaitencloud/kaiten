package rundb

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/sqlc"
)

// Check is one turn at comparing what is recorded for an organization with what
// still exists there. It holds nothing: a run may start at any time during it,
// and Withdraw then answers ErrAlreadyRunning.
type Check struct {
	// Run is what was recorded when the check started.
	Run Run

	store *Store
	rec   record
}

// BeginCheck takes the turn to check externalOrgID, nil when there is nothing
// recorded, when a run is in progress, or when the last check is more recent
// than every. Of several callers at once, one gets it.
func (s *Store) BeginCheck(ctx context.Context, externalOrgID string, every time.Duration) (*Check, error) {
	row, err := s.queries.CheckDemoSeedRun(ctx, sqlc.CheckDemoSeedRunParams{
		ExternalOrganizationID: externalOrgID,
		CheckedAt:              time.Now().UTC().Format(time.RFC3339Nano),
		LeaseSeconds:           s.leaseTTL.Seconds(),
		EverySeconds:           every.Seconds(),
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("begin check: %w", err)
	}
	run, rec, err := decodeRun(sqlc.GetLatestDemoSeedRunRow{
		ExternalOrganizationID: externalOrgID, Status: row.Status, Entities: row.Entities,
		// The query passes over a run in progress.
		Expired: true,
	})
	if err != nil {
		return nil, err
	}
	return &Check{Run: run, store: s, rec: rec}, nil
}

// Withdrawal is the lease of the run that follows a check which found something
// missing. No seed or reset starts during it. From its start the dataset is
// recorded as incomplete, so that a seed may clear what is left and start over;
// it is recorded as removed when it was whole, and not when a failed run, which
// its Failure already tells of, may be what left it so.
type Withdrawal struct {
	lease *Lease
	check *Check
}

// Withdraw starts it. It returns ErrAlreadyRunning if a run started since the
// check, finished or not: what was found is then out of date.
func (c *Check) Withdraw(ctx context.Context) (*Withdrawal, error) {
	run := recordedRun{Owner: uuid.NewString(), Operation: operationWithdraw}
	claim, err := json.Marshal(recordState{Incomplete: true, Run: &run, DataRemoved: c.removed()})
	if err != nil {
		return nil, fmt.Errorf("encode withdrawal: %w", err)
	}
	org := c.Run.ExternalOrganizationID
	rows, err := c.store.queries.WithdrawDemoSeedRun(ctx, sqlc.WithdrawDemoSeedRunParams{
		ExternalOrganizationID: org, Claim: claim, CheckedAt: c.rec.CheckedAt, LeaseSeconds: c.store.leaseTTL.Seconds(),
	})
	if err != nil {
		return nil, fmt.Errorf("withdraw: %w", err)
	}
	if rows == 0 {
		return nil, ErrAlreadyRunning
	}
	return &Withdrawal{lease: &Lease{queries: c.store.queries, ttl: c.store.leaseTTL, org: org, run: run}, check: c}, nil
}

func (c *Check) removed() bool {
	return c.Run.DataRemoved || c.Run.Complete && c.Run.Failure == nil
}

// Finish ends it, leaving what the check found on record.
func (w *Withdrawal) Finish(ctx context.Context) error {
	state := w.previous()
	state.Incomplete, state.DataRemoved = true, w.check.removed()
	return w.finish(ctx, state)
}

// Abandon ends it with the record as it was before, for a later check to find
// the same again.
func (w *Withdrawal) Abandon(ctx context.Context) error {
	return w.finish(ctx, w.previous())
}

func (w *Withdrawal) finish(ctx context.Context, state recordState) error {
	encoded, err := json.Marshal(record{Entities: w.check.rec.Entities, recordState: state})
	if err != nil {
		return fmt.Errorf("encode entities: %w", err)
	}
	status := StatusSucceeded
	if state.Run != nil {
		status = StatusFailed
	}
	return w.lease.finish(ctx, status, encoded)
}

// previous is the state the check found, an interrupted run now a failed one.
func (w *Withdrawal) previous() recordState {
	state := w.check.rec.recordState
	state.Run = nil
	if failure := w.check.Run.Failure; failure != nil {
		state.Run = &recordedRun{Operation: failure.Operation, Failure: failure.Reason}
	}
	return state
}
