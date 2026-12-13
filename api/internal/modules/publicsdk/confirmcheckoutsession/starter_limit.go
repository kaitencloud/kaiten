package confirmcheckoutsession

import (
	"context"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/modules/publicsdk/infrastructure/db"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

const (
	starterFamilySlug = "kaiten-starter"
	starterOwnerLimit = 3
)

// Use the same transaction that creates the instance. Keep the count in a
// separate statement so it sees the last holder's committed checkout after
// waiting on the lock (PostgreSQL READ COMMITTED).
func enforceStarterOwnerLimit(ctx context.Context, q *db.Queries, organizationID uuid.UUID, email string) error {
	if err := q.LockStarterOwner(ctx, db.LockStarterOwnerParams{OrganizationID: organizationID, Email: email}); err != nil {
		return err
	}
	count, err := q.CountStarterInstancesByOwner(ctx, db.CountStarterInstancesByOwnerParams{
		OrganizationID: organizationID, Email: email, FamilySlug: starterFamilySlug,
	})
	if err != nil {
		return err
	}
	if count >= starterOwnerLimit {
		return kaitenerrors.Conflict(operation+".OwnerLimitReached", "this email cannot create another Starter organization; use an existing organization or contact support")
	}
	return nil
}
