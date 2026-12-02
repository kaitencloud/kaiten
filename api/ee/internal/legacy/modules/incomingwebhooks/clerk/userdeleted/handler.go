package userdeleted

import (
	"context"
	"errors"
	"fmt"
	"net/http"

	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	sdk "github.com/kaitencloud/sdk-go"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/incomingwebhooks/clerk/common"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/incomingwebhooks/clerk/schema"
)

type Handler struct {
	kaitenClient *sdk.PlatformClient
}

func NewHandler(kaitenClient *sdk.PlatformClient) *Handler {
	return &Handler{kaitenClient: kaitenClient}
}

// Handle deletes the user identified by the Clerk event's external id,
// deterministically derived the same way JIT provisioning derives it.
func (h *Handler) Handle(ctx context.Context, event schema.Event) error {
	payload, ok := event.Data.(schema.UserPayload)
	if !ok {
		return fmt.Errorf("userdeleted: unexpected event data type %T", event.Data)
	}

	userID := externalid.DeriveUserID(payload.ID)

	err := h.kaitenClient.Users.Delete(ctx, userID.String())
	if err != nil {
		var sdkErr *sdk.Error
		if errors.As(err, &sdkErr) && sdkErr.StatusCode == http.StatusNotFound {
			// Idempotent: user already deleted (or never materialized),
			// nothing to do.
			return common.ErrNoOp
		}
		return fmt.Errorf("delete user: %w", err)
	}

	return nil
}
