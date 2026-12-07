package demo

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
)

// The retained store is keyed by the external organization ID. Use the same
// projection as GetLatestDemoSeedRun in the legacy SQLC query.
const latestRun = `SELECT external_organization_id, status, entities
FROM demo_seed_run
WHERE external_organization_id = $1`

type queryer interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

type RunReader struct{ db queryer }

func NewRunReader(db queryer) *RunReader { return &RunReader{db: db} }

func (r *RunReader) Latest(ctx context.Context, org string) (seeded, seeding bool, err error) {
	var key, status string
	var stored []byte
	if err := r.db.QueryRow(ctx, latestRun, org).Scan(&key, &status, &stored); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return false, false, nil
		}
		return false, false, fmt.Errorf("get latest demo run: %w", err)
	}
	if key != org {
		return false, false, errors.New("demo run belongs to a different organization")
	}
	if len(stored) != 0 {
		// Preserve the legacy typed JSON decode; do not reserialize or expose the
		// ownership payload, including fields not understood by this read.
		var decoded entities
		if err := json.Unmarshal(stored, &decoded); err != nil {
			return false, false, fmt.Errorf("decode stored entities: %w", err)
		}
	}
	return len(stored) != 0, status == "running", nil
}

// Read-only projection of the legacy rundb.Entities JSON type. Field names and
// types matter: a reset can leave earlier successful entities on a failed run.
type entities struct {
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
	FallbackFamilySlugs   []string
	AddonSlugs            []string
	VoucherIDs            []string
}
