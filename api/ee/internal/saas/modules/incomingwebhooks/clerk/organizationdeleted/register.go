package organizationdeleted

import (
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/incomingwebhooks/clerk/common"
)

// NewUseCase creates a new OrganizationDeleted handler with all dependencies wired.
func NewUseCase(deletes common.Deleter) common.Handler {
	return NewHandler(deletes)
}
