// Package betaauthority provides the transaction-bound Core authorization check for Beta.
package betaauthority

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/kaitencloud/kaiten/api/internal/modules/users/schema"
)

// LockLiveAdministrator verifies the built-in administrator assignment of a
// live human member. Use the same transaction to perform the protected write:
// disabling the member, demoting them or deleting the actor/tenant must wait.
func LockLiveAdministrator(ctx context.Context, tx pgx.Tx, organizationID, userID uuid.UUID) (bool, error) {
	var id uuid.UUID
	err := tx.QueryRow(ctx, `
SELECT a.user_id
FROM user_organization_authorization a
JOIN user_on_organization m ON m.organization_id = a.organization_id AND m.user_id = a.user_id
JOIN organization o ON o.id = m.organization_id
JOIN "user" u ON u.id = m.user_id
WHERE a.organization_id = $1 AND a.user_id = $2 AND a.enabled AND $3 = ANY(a.roles)
  AND m.deleted_at IS NULL AND u.deleted_at IS NULL AND u.type = 'human'
  AND u.external_id NOT LIKE 'system:%'
FOR SHARE OF a, m, o, u`, organizationID, userID, schema.RoleAdministrator).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}
