package userdeleted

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

// Handle deletes the user using the same deterministic identifiers
// as JIT provisioning; no lookup by external ID is needed.
func (h *Handler) Handle(ctx context.Context, event schema.Event) error {
	payload, ok := event.Data.(schema.UserPayload)
	if !ok {
		return fmt.Errorf("userdeleted: unexpected event data type %T", event.Data)
	}

	userID := externalid.DeriveUserID(payload.ID)
	if err := h.deletes.DeleteUser(ctx, userID); err != nil {
		return fmt.Errorf("delete user: %w", err)
	}
	return nil
}
