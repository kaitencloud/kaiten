package organizationmembershipdeleted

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

// Handle removes the membership identified by the Clerk event's external
// org/user ids, both deterministically derived — no lookup call needed.
func (h *Handler) Handle(ctx context.Context, event schema.Event) error {
	payload, ok := event.Data.(schema.OrganizationMembershipPayload)
	if !ok {
		return fmt.Errorf("organizationmembershipdeleted: unexpected event data type %T", event.Data)
	}

	organizationID := externalid.DeriveOrganizationID(payload.Organization.ID)
	userID := externalid.DeriveUserID(payload.PublicUserData.UserID)

	err := h.kaitenClient.Organizations.DeleteMembership(ctx, organizationID.String(), userID.String())
	if err != nil {
		var sdkErr *sdk.Error
		if errors.As(err, &sdkErr) && sdkErr.StatusCode == http.StatusNotFound {
			// Idempotent: membership already removed (or the org/user
			// never materialized), nothing to do.
			return common.ErrNoOp
		}
		return fmt.Errorf("delete membership: %w", err)
	}

	return nil
}
