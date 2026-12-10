package platformflags

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// LockCustomerBeta checks the stored lifecycle stage in the explicitly pinned
// vendor catalogue. It does not evaluate the flag or change its rollout.
// The row remains locked against stage/slug changes and removal until commit.
func LockCustomerBeta(ctx context.Context, tx pgx.Tx, vendorOrg uuid.UUID, slug string) (bool, error) {
	var id uuid.UUID
	err := tx.QueryRow(ctx, `
SELECT id FROM feature_flags
WHERE organization_id = $1 AND slug = $2
  AND metadata->>'stage' IN ('public_beta', 'open_beta')
FOR SHARE`, vendorOrg, slug).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}
