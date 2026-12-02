package organizationdeleted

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

// Handle deletes the organization identified by the Clerk event's external
// id. Kaiten's internal organization id is derived deterministically
// (api/pkg/externalid), same as JIT provisioning uses to materialize it in
// the first place — no lookup call needed before the delete.
func (h *Handler) Handle(ctx context.Context, event schema.Event) error {
	payload, ok := event.Data.(schema.OrganizationPayload)
	if !ok {
		return fmt.Errorf("organizationdeleted: unexpected event data type %T", event.Data)
	}

	organizationID := externalid.DeriveOrganizationID(payload.ID)

	err := h.kaitenClient.Organizations.Delete(ctx, organizationID.String())
	if err != nil {
		var sdkErr *sdk.Error
		if errors.As(err, &sdkErr) && sdkErr.StatusCode == http.StatusNotFound {
			// Idempotent: organization already deleted (or never
			// materialized — e.g. no user ever authenticated against it),
			// nothing to do.
			return common.ErrNoOp
		}
		return fmt.Errorf("delete organization: %w", err)
	}

	return nil
}
