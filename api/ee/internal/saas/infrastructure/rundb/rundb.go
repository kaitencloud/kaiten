// Package rundb tracks demo seed run state, keyed by the caller's kaiten
// external org id, in saas-api's own dedicated database.
//
// A run holds a lease on its organization's row (Lease): it renews it while it
// works, records what it creates as it creates it, and writes nothing once
// another run has taken the row over.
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

var (
	// ErrAlreadyRunning is returned by Claim when a seed or reset run is
	// already in progress for the given org.
	ErrAlreadyRunning = errors.New("rundb: a run is already in progress")
	// ErrAlreadySeeded is returned by Claim when a seed is asked of an org
	// that holds the whole dataset already.
	ErrAlreadySeeded = errors.New("rundb: the demo data is already there")
	// ErrLeaseLost is returned to a run that no longer holds its row: another
	// one took it over, or it could not be renewed in time.
	ErrLeaseLost = errors.New("rundb: the run lost its lease")
)

// DefaultLeaseTTL bounds how long a 'running' row is trusted after its last
// renewal. Past it the run is reported as interrupted and Claim takes the row
// over: its process crashed or was killed, since a live one renews the lease
// several times over that period, however long the run is. A run that cannot
// renew for that long stops by itself.
const DefaultLeaseTTL = 3 * time.Minute

type Status string

const (
	StatusRunning   Status = "running"
	StatusSucceeded Status = "succeeded"
	StatusFailed    Status = "failed"
)

// Operation is what a run does.
type Operation string

const (
	OperationSeed  Operation = "seed"
	OperationReset Operation = "reset"
	// operationWithdraw is the end of a check that found part of the data gone:
	// see Check. It is never shown as a run in progress, nor as one that failed.
	operationWithdraw Operation = "withdraw"
)

// Reason says why a run failed, in terms that can be shown to anyone: never an
// error's text, never an identifier. The error itself is in the logs.
type Reason string

const (
	// ReasonInterrupted: the process running it stopped, or lost its lease.
	ReasonInterrupted Reason = "interrupted"
	// ReasonSessionExpired: the credential was no longer accepted.
	ReasonSessionExpired Reason = "session_expired"
	// ReasonForbidden: the credential lacks a permission.
	ReasonForbidden Reason = "forbidden"
	// ReasonLimitReached: the organization's plan allows no more of something.
	ReasonLimitReached Reason = "limit_reached"
	// ReasonConflict: something of the organization's is in the way.
	ReasonConflict Reason = "conflict"
	// ReasonUnavailable: a dependency did not answer; trying again may work.
	ReasonUnavailable Reason = "unavailable"
	// ReasonUnknown: anything else, and every run that failed before reasons
	// were recorded.
	ReasonUnknown Reason = "unknown"
)

// Entities are the slugs of everything seed runs created in kaiten and no
// reset removed since -- persisted in the demo_seed_run.entities jsonb column
// as they are created, so a later Reset knows exactly what to delete without
// listing/guessing at it, whether the seed finished or not.
//
// This must stay structurally identical to seed.Entities: both
// internal/modules/demo/seed/seeddemo and .../resetdemo convert directly
// between the two types (seed.Entities(entities) / rundb.Entities(result)),
// which only compiles when the underlying struct shapes match field-for-
// field.
type Entities struct {
	EntitlementGroupSlugs []string
	EntitlementSlugs      []string
	LicenseSlugs          []string
	DeploymentZoneSlugs   []string
	ComponentSlugs        []string
	ReleaseSlugs          []string
	MetadataFieldIDs      []string
	CustomerSlugs         []string
	InstanceSlugs         []string
	FeatureFlagSlugs      []string
	ServiceAccountSlug    string

	// The billing catalogue's. A row recorded before it existed decodes them
	// empty, which is what a seed without billing records anyway.
	FallbackFamilySlugs []string
	AddonSlugs          []string
	VoucherIDs          []string
}

// Empty reports whether there is nothing for a Reset to remove. The service
// account does not count: Reset leaves it.
func (e Entities) Empty() bool {
	for _, list := range [][]string{
		e.EntitlementGroupSlugs, e.EntitlementSlugs, e.LicenseSlugs, e.DeploymentZoneSlugs,
		e.ComponentSlugs, e.ReleaseSlugs, e.MetadataFieldIDs, e.CustomerSlugs, e.InstanceSlugs,
		e.FeatureFlagSlugs, e.FallbackFamilySlugs, e.AddonSlugs, e.VoucherIDs,
	} {
		if len(list) > 0 {
			return false
		}
	}
	return true
}

// record is the entities column. A complete dataset is its list alone, which
// is also what every row written before Incomplete and Run existed holds; a
// version that does not know those two ignores them, and finds in the list
// what its own Reset needs.
type record struct {
	Entities
	recordState
}

type recordState struct {
	// Incomplete: a run started writing or removing the dataset and did not
	// finish, so the list is what may be there, not the whole of it.
	Incomplete bool `json:",omitempty"`
	// Run is the run in progress, or the last one when it failed.
	Run *recordedRun `json:",omitempty"`
	// DataRemoved: a check found that part of a whole dataset had been deleted
	// by something else than a run.
	DataRemoved bool `json:",omitempty"`
	// CheckedAt is when the last check of a finished run's list started
	// (RFC 3339). Every run that writes the list drops it.
	CheckedAt string `json:",omitempty"`
}

// claimState is a recordState merged over the recorded one, whose DataRemoved
// and CheckedAt it therefore writes even when they are empty.
type claimState struct {
	recordState
	DataRemoved bool
	CheckedAt   *string
}

type recordedRun struct {
	Owner     string    `json:",omitempty"`
	Operation Operation `json:",omitempty"`
	Failure   Reason    `json:",omitempty"`
}

// Failure is a last run that did not finish.
type Failure struct {
	Operation Operation
	Reason    Reason
}

// Run is what an organization's row says, as of the read.
type Run struct {
	ExternalOrganizationID string
	Status                 Status
	// Entities is what runs created and none removed since, nil when nothing
	// is recorded. It, not Status, is the source of truth for "is there demo
	// data right now": Status only reflects the *last* operation, which may
	// itself have been a reset.
	Entities *Entities
	// Complete: Entities is the whole dataset.
	Complete bool
	// Running is the operation in progress, under a live lease; "" when none.
	Running Operation
	// Failure is set when the last run failed, or stopped renewing its lease.
	Failure *Failure
	// DataRemoved: the dataset was whole, and part of it was then deleted by
	// something else than a run. Entities still lists all of it.
	DataRemoved bool
	// CheckedAt is when Entities was last checked against what exists, zero
	// when it never was.
	CheckedAt time.Time
}

// Queries is what the Store asks of the database: sqlc.Queries, or
// rundbtest's stand-in for it.
type Queries interface {
	GetLatestDemoSeedRun(context.Context, sqlc.GetLatestDemoSeedRunParams) (sqlc.GetLatestDemoSeedRunRow, error)
	ClaimDemoSeedRun(context.Context, sqlc.ClaimDemoSeedRunParams) ([]byte, error)
	RenewDemoSeedRun(context.Context, sqlc.RenewDemoSeedRunParams) (int64, error)
	RecordDemoSeedRunEntities(context.Context, sqlc.RecordDemoSeedRunEntitiesParams) (int64, error)
	FinishDemoSeedRun(context.Context, sqlc.FinishDemoSeedRunParams) (int64, error)
	CheckDemoSeedRun(context.Context, sqlc.CheckDemoSeedRunParams) (sqlc.CheckDemoSeedRunRow, error)
	WithdrawDemoSeedRun(context.Context, sqlc.WithdrawDemoSeedRunParams) (int64, error)
}

type Store struct {
	queries  Queries
	leaseTTL time.Duration
}

// New creates a Store. leaseTTL is how long a 'running' row is trusted after
// its last renewal — see DefaultLeaseTTL.
func New(queries Queries, leaseTTL time.Duration) *Store {
	return &Store{queries: queries, leaseTTL: leaseTTL}
}

// Latest returns the most recent run for externalOrgID, or (Run{}, false) if
// none has ever been recorded.
func (s *Store) Latest(ctx context.Context, externalOrgID string) (Run, bool, error) {
	row, err := s.queries.GetLatestDemoSeedRun(ctx, sqlc.GetLatestDemoSeedRunParams{
		ExternalOrganizationID: externalOrgID,
		LeaseSeconds:           s.leaseTTL.Seconds(),
	})
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return Run{}, false, nil
	case err != nil:
		return Run{}, false, fmt.Errorf("get latest run: %w", err)
	case row.ExternalOrganizationID != externalOrgID:
		return Run{}, false, errors.New("get latest run: the row belongs to a different organization")
	}

	run, _, err := decodeRun(row)
	if err != nil {
		return Run{}, false, err
	}
	return run, true, nil
}

func decodeRun(row sqlc.GetLatestDemoSeedRunRow) (Run, record, error) {
	run := Run{ExternalOrganizationID: row.ExternalOrganizationID, Status: Status(row.Status)}

	var rec record
	if len(row.Entities) > 0 {
		if err := json.Unmarshal(row.Entities, &rec); err != nil {
			return Run{}, record{}, fmt.Errorf("decode stored entities: %w", err)
		}
		run.Complete = !rec.Incomplete
		if run.Complete || !rec.Empty() {
			run.Entities = &rec.Entities
		}
		run.DataRemoved = rec.DataRemoved
		// One that cannot be read is as good as none: it is checked again.
		run.CheckedAt, _ = time.Parse(time.RFC3339Nano, rec.CheckedAt)
	}

	last := recordedRun{}
	if rec.Run != nil {
		last = *rec.Run
	}
	if last.Operation == "" {
		// A row written before operations were recorded: Seed was refused over
		// existing data and Reset without any, so what is there tells which.
		last.Operation = OperationSeed
		if run.Entities != nil {
			last.Operation = OperationReset
		}
	}

	switch {
	case last.Operation == operationWithdraw:
		// What it found is recorded from its start, and the next check does what
		// it did not get to.
	case run.Status == StatusRunning && !row.Expired:
		run.Running = last.Operation
	case run.Status == StatusRunning:
		run.Failure = &Failure{Operation: last.Operation, Reason: ReasonInterrupted}
	case run.Status == StatusFailed:
		if last.Failure == "" {
			last.Failure = ReasonUnknown
		}
		run.Failure = &Failure{Operation: last.Operation, Reason: last.Failure}
	}
	return run, rec, nil
}

// Claim atomically starts a run for externalOrgID and returns the lease it
// works under. It returns ErrAlreadyRunning while another run holds a live
// lease, and ErrAlreadySeeded for a seed over a complete dataset. A row whose
// lease expired is taken over -- see DefaultLeaseTTL.
//
// What was recorded stays recorded, now as incomplete: from here on the run
// may change any of it. It answers for the data from now on, so what a check
// found of it is dropped.
func (s *Store) Claim(ctx context.Context, externalOrgID string, operation Operation) (*Lease, error) {
	run := recordedRun{Owner: uuid.NewString(), Operation: operation}
	claim, err := json.Marshal(claimState{
		recordState: recordState{Incomplete: true, Run: &run}, DataRemoved: false, CheckedAt: nil,
	})
	if err != nil {
		return nil, fmt.Errorf("encode claim: %w", err)
	}

	claimedAt := time.Now()
	stored, err := s.queries.ClaimDemoSeedRun(ctx, sqlc.ClaimDemoSeedRunParams{
		ExternalOrganizationID: externalOrgID,
		Claim:                  claim,
		LeaseSeconds:           s.leaseTTL.Seconds(),
		RefuseComplete:         operation == OperationSeed,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, s.refusal(ctx, externalOrgID)
	}
	if err != nil {
		return nil, fmt.Errorf("claim run: %w", err)
	}

	var rec record
	if err := json.Unmarshal(stored, &rec); err != nil {
		return nil, fmt.Errorf("decode stored entities: %w", err)
	}
	return &Lease{
		queries: s.queries, ttl: s.leaseTTL, org: externalOrgID, run: run,
		entities: rec.Entities, renewedAt: claimedAt,
	}, nil
}

// refusal says why the row could not be claimed.
func (s *Store) refusal(ctx context.Context, externalOrgID string) error {
	run, _, err := s.Latest(ctx, externalOrgID)
	if err != nil {
		return err
	}
	if run.Running == "" && run.Complete {
		return ErrAlreadySeeded
	}
	return ErrAlreadyRunning
}
