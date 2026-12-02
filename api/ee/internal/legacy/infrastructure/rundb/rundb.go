// Package rundb tracks demo seed run state, keyed by the caller's kaiten
// external org id, in saas-api's own dedicated database.
package rundb

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/sqlc"
)

// ErrAlreadyRunning is returned by Claim when a seed or reset run is already
// in progress for the given org.
var ErrAlreadyRunning = errors.New("rundb: a run is already in progress")

// DefaultLeaseTTL bounds how long a 'running' row is trusted before Claim
// treats it as abandoned and reclaims it. A crash, OOM kill, or ungraceful
// pod restart mid-seed/reset previously left status='running' forever, with
// no operator path short of manual SQL to unstick that org (see the
// runSeed/runReset goroutines' own doc comments for the other half of this
// fix — draining them at shutdown). Real seed/reset runs make a handful of
// sequential calls to kaiten's public API and finish in seconds; this TTL
// is deliberately generous so it never fires on a legitimate slow run.
const DefaultLeaseTTL = 15 * time.Minute

type Status string

const (
	StatusRunning   Status = "running"
	StatusSucceeded Status = "succeeded"
	StatusFailed    Status = "failed"
)

// Entities are the slugs of everything a successful seed run created in
// kaiten -- persisted (as the demo_seed_run.entities jsonb column) so a
// later Reset knows exactly what to delete without listing/guessing at it.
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

type Run struct {
	ExternalOrganizationID string
	Status                 Status
	// Non-nil exactly when a seed has succeeded and no reset has cleared it
	// since -- this, not Status, is the source of truth for "is there demo
	// data right now": Status only reflects the outcome of the *last*
	// operation (which may itself have been a reset).
	Entities *Entities
}

type Store struct {
	queries  *sqlc.Queries
	leaseTTL time.Duration
}

// New creates a Store. leaseTTL is how long a claimed ('running') row is
// trusted before Claim treats it as abandoned and reclaims it — see
// DefaultLeaseTTL.
func New(queries *sqlc.Queries, leaseTTL time.Duration) *Store {
	return &Store{queries: queries, leaseTTL: leaseTTL}
}

// Latest returns the most recent run for externalOrgID, or (Run{}, false) if
// none has ever been recorded.
func (s *Store) Latest(ctx context.Context, externalOrgID string) (Run, bool, error) {
	row, err := s.queries.GetLatestDemoSeedRun(ctx, externalOrgID)

	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return Run{}, false, nil
	case err != nil:
		return Run{}, false, fmt.Errorf("get latest run: %w", err)
	}

	run := Run{ExternalOrganizationID: row.ExternalOrganizationID, Status: Status(row.Status)}
	if len(row.Entities) > 0 {
		var entities Entities
		if err := json.Unmarshal(row.Entities, &entities); err != nil {
			return Run{}, false, fmt.Errorf("decode stored entities: %w", err)
		}
		run.Entities = &entities
	}

	return run, true, nil
}

// Claim atomically starts a new run for externalOrgID, or returns
// ErrAlreadyRunning if one is already in progress. Leaves any previously
// recorded Entities untouched until Finish* records the new outcome, so
// status stays accurate (Seeded reflects real state, not "an operation is
// in flight") for the duration of the run.
//
// A 'running' row older than leaseTTL is treated as abandoned (the process
// that claimed it crashed or was killed before calling Finish*) and is
// reclaimed rather than blocking forever — see DefaultLeaseTTL.
func (s *Store) Claim(ctx context.Context, externalOrgID string) error {
	staleBefore := time.Now().Add(-s.leaseTTL)

	rowsAffected, err := s.queries.ClaimDemoSeedRun(ctx, sqlc.ClaimDemoSeedRunParams{
		ExternalOrganizationID: externalOrgID,
		StaleBefore:            pgtype.Timestamptz{Time: staleBefore, Valid: true},
	})
	if err != nil {
		return fmt.Errorf("claim run: %w", err)
	}

	if rowsAffected == 0 {
		return ErrAlreadyRunning
	}

	return nil
}

// FinishSeeded records a successful seed run, storing the slugs Reset will
// later need to delete exactly what this run created.
func (s *Store) FinishSeeded(ctx context.Context, externalOrgID string, entities Entities) error {
	encoded, err := json.Marshal(entities)
	if err != nil {
		return fmt.Errorf("encode entities: %w", err)
	}

	if err := s.queries.FinishDemoSeedRunSeeded(ctx, sqlc.FinishDemoSeedRunSeededParams{
		ExternalOrganizationID: externalOrgID,
		Entities:               encoded,
	}); err != nil {
		return fmt.Errorf("finish seeded run: %w", err)
	}
	return nil
}

// FinishReset records a successful reset, clearing the stored entity slugs
// back to empty -- the org has no demo data again.
func (s *Store) FinishReset(ctx context.Context, externalOrgID string) error {
	if err := s.queries.FinishDemoSeedRunReset(ctx, externalOrgID); err != nil {
		return fmt.Errorf("finish reset run: %w", err)
	}
	return nil
}

// FinishFailed records a failed run (seed or reset), leaving any previously
// stored entity slugs untouched -- a failed reset must not make the UI
// think the org's existing data disappeared, and a failed seed has nothing
// new to record.
func (s *Store) FinishFailed(ctx context.Context, externalOrgID string) error {
	if err := s.queries.FinishDemoSeedRunFailed(ctx, externalOrgID); err != nil {
		return fmt.Errorf("finish failed run: %w", err)
	}
	return nil
}
