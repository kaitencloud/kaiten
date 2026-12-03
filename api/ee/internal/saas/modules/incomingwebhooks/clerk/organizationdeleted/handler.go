package organizationdeleted

import (
	"context"
	"fmt"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/incomingwebhooks/clerk/common"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/incomingwebhooks/clerk/schema"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
)

type Handler struct {
	deletes common.Deleter
}

func NewHandler(deletes common.Deleter) *Handler {
	return &Handler{deletes: deletes}
}

// Handle deletes the organization using the same deterministic identifiers
// as JIT provisioning; no lookup by external ID is needed.
func (h *Handler) Handle(ctx context.Context, event schema.Event) error {
	payload, ok := event.Data.(schema.OrganizationPayload)
	if !ok {
		return fmt.Errorf("organizationdeleted: unexpected event data type %T", event.Data)
	}

	organizationID := externalid.DeriveOrganizationID(payload.ID)
	if err := h.deletes.DeleteOrganization(ctx, organizationID); err != nil {
		return fmt.Errorf("delete organization: %w", err)
	}
	return nil
}
