// Package rundbtest stands in for the demo_seed_run table in tests that need
// a rundb.Store and no database. The queries themselves are tested against
// PostgreSQL in rundb; this follows what they do.
package rundbtest

import (
	"context"
	"encoding/json"
	"maps"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/sqlc"
)

// Row is one organization's row.
type Row struct {
	Status    string
	StartedAt time.Time
	Entities  []byte // nil is NULL
}

// Memory implements rundb.Queries.
type Memory struct {
	mu   sync.Mutex
	rows map[string]Row
	err  error
}

func New() *Memory { return &Memory{rows: map[string]Row{}} }

// Put writes a row as a process of any version may have left it.
func (m *Memory) Put(org string, row Row) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.rows[org] = row
}

func (m *Memory) Row(org string) Row {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.rows[org]
}

// Fail makes every query answer err, until Fail(nil).
func (m *Memory) Fail(err error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.err = err
}

func expired(row Row, leaseSeconds float64) bool {
	return row.Status == "running" && time.Since(row.StartedAt).Seconds() > leaseSeconds
}

func fields(entities []byte) (map[string]json.RawMessage, error) {
	decoded := map[string]json.RawMessage{}
	if entities == nil {
		return decoded, nil
	}
	err := json.Unmarshal(entities, &decoded)
	return decoded, err
}

func (m *Memory) GetLatestDemoSeedRun(ctx context.Context, arg sqlc.GetLatestDemoSeedRunParams) (sqlc.GetLatestDemoSeedRunRow, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.failure(ctx); err != nil {
		return sqlc.GetLatestDemoSeedRunRow{}, err
	}
	row, ok := m.rows[arg.ExternalOrganizationID]
	if !ok {
		return sqlc.GetLatestDemoSeedRunRow{}, pgx.ErrNoRows
	}
	return sqlc.GetLatestDemoSeedRunRow{
		ExternalOrganizationID: arg.ExternalOrganizationID, Status: row.Status, Entities: row.Entities,
		Expired: expired(row, arg.LeaseSeconds),
	}, nil
}

func (m *Memory) ClaimDemoSeedRun(ctx context.Context, arg sqlc.ClaimDemoSeedRunParams) ([]byte, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.failure(ctx); err != nil {
		return nil, err
	}
	row := m.rows[arg.ExternalOrganizationID]
	recorded, err := fields(row.Entities)
	if err != nil {
		return nil, err
	}
	live := row.Status == "running" && !expired(row, arg.LeaseSeconds)
	complete := row.Entities != nil && string(recorded["Incomplete"]) != "true"
	if live || arg.RefuseComplete && complete {
		return nil, pgx.ErrNoRows
	}
	claim, err := fields(arg.Claim)
	if err != nil {
		return nil, err
	}
	maps.Copy(recorded, claim)
	entities, err := json.Marshal(recorded)
	if err != nil {
		return nil, err
	}
	m.rows[arg.ExternalOrganizationID] = Row{Status: "running", StartedAt: time.Now(), Entities: entities}
	return entities, nil
}

func (m *Memory) RenewDemoSeedRun(ctx context.Context, arg sqlc.RenewDemoSeedRunParams) (int64, error) {
	return m.update(ctx, arg.ExternalOrganizationID, arg.Owner, func(row *Row) { row.StartedAt = time.Now() })
}

func (m *Memory) RecordDemoSeedRunEntities(ctx context.Context, arg sqlc.RecordDemoSeedRunEntitiesParams) (int64, error) {
	return m.update(ctx, arg.ExternalOrganizationID, arg.Owner, func(row *Row) {
		row.StartedAt, row.Entities = time.Now(), arg.Entities
	})
}

func (m *Memory) FinishDemoSeedRun(ctx context.Context, arg sqlc.FinishDemoSeedRunParams) (int64, error) {
	return m.update(ctx, arg.ExternalOrganizationID, arg.Owner, func(row *Row) {
		row.Status, row.Entities = arg.Status, arg.Entities
	})
}

func (m *Memory) CheckDemoSeedRun(ctx context.Context, arg sqlc.CheckDemoSeedRunParams) (sqlc.CheckDemoSeedRunRow, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.failure(ctx); err != nil {
		return sqlc.CheckDemoSeedRunRow{}, err
	}
	row, recorded, err := m.idle(arg.ExternalOrganizationID, arg.LeaseSeconds)
	if err != nil {
		return sqlc.CheckDemoSeedRunRow{}, err
	}
	if recorded == nil {
		return sqlc.CheckDemoSeedRunRow{}, pgx.ErrNoRows
	}
	if last := checkedAt(recorded); last != "" {
		at, err := time.Parse(time.RFC3339Nano, last)
		if err != nil {
			return sqlc.CheckDemoSeedRunRow{}, err
		}
		if time.Since(at).Seconds() <= arg.EverySeconds {
			return sqlc.CheckDemoSeedRunRow{}, pgx.ErrNoRows
		}
	}
	if recorded["CheckedAt"], err = json.Marshal(arg.CheckedAt); err != nil {
		return sqlc.CheckDemoSeedRunRow{}, err
	}
	if row.Entities, err = json.Marshal(recorded); err != nil {
		return sqlc.CheckDemoSeedRunRow{}, err
	}
	m.rows[arg.ExternalOrganizationID] = row
	return sqlc.CheckDemoSeedRunRow{Status: row.Status, Entities: row.Entities}, nil
}

func (m *Memory) WithdrawDemoSeedRun(ctx context.Context, arg sqlc.WithdrawDemoSeedRunParams) (int64, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.failure(ctx); err != nil {
		return 0, err
	}
	_, recorded, err := m.idle(arg.ExternalOrganizationID, arg.LeaseSeconds)
	if err != nil || recorded == nil || checkedAt(recorded) != arg.CheckedAt {
		return 0, err
	}
	claim, err := fields(arg.Claim)
	if err != nil {
		return 0, err
	}
	maps.Copy(recorded, claim)
	entities, err := json.Marshal(recorded)
	if err != nil {
		return 0, err
	}
	m.rows[arg.ExternalOrganizationID] = Row{Status: "running", StartedAt: time.Now(), Entities: entities}
	return 1, nil
}

// idle is the organization's row and what it records, nil when it records
// nothing or when a run holds it.
func (m *Memory) idle(org string, leaseSeconds float64) (Row, map[string]json.RawMessage, error) {
	row, ok := m.rows[org]
	if !ok || row.Entities == nil || row.Status == "running" && !expired(row, leaseSeconds) {
		return Row{}, nil, nil
	}
	recorded, err := fields(row.Entities)
	return row, recorded, err
}

func checkedAt(recorded map[string]json.RawMessage) (at string) {
	_ = json.Unmarshal(recorded["CheckedAt"], &at)
	return at
}

// update changes the row when owner's run holds it, and counts it.
func (m *Memory) update(ctx context.Context, org, owner string, change func(*Row)) (int64, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.failure(ctx); err != nil {
		return 0, err
	}
	row := m.rows[org]
	var recorded struct{ Run struct{ Owner string } }
	if row.Entities != nil {
		if err := json.Unmarshal(row.Entities, &recorded); err != nil {
			return 0, err
		}
	}
	if row.Status != "running" || recorded.Run.Owner != owner {
		return 0, nil
	}
	change(&row)
	m.rows[org] = row
	return 1, nil
}

func (m *Memory) failure(ctx context.Context) error {
	if m.err != nil {
		return m.err
	}
	return ctx.Err()
}
