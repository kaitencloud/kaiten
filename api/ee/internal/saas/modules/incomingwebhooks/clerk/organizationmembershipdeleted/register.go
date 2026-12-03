package organizationmembershipdeleted

import (
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/incomingwebhooks/clerk/common"
)

// NewUseCase creates a new OrganizationMembershipDeleted handler with all dependencies wired.
func NewUseCase(deletes common.Deleter) common.Handler {
	return NewHandler(deletes)
}
