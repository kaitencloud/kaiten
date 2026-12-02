package getwebhooks

import (
	"context"
	"log/slog"

	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	svix "github.com/svix/svix-webhooks/go"

	svixhelper "github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/svix"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/schema"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
)

type Handler struct {
	svixClient *svix.Svix
}

func NewHandler(svixClient *svix.Svix) *Handler {
	return &Handler{svixClient: svixClient}
}

func (h *Handler) Handle(ctx context.Context) ([]*schema.Webhook, error) {
	p, ok := principal.FromContext(ctx)
	if !ok {
		return nil, kaitenerrors.Unauthorized("GetWebhooks.MissingPrincipal", "no authenticated caller in context")
	}

	appID := externalid.DeriveOrganizationID(p.ExternalOrganizationID).String()

	endpoints, err := h.svixClient.Endpoint.List(ctx, appID, nil)
	if err != nil {
		if svixhelper.IsNotFound(err) {
			// No Svix application yet for this org -- nothing configured.
			return []*schema.Webhook{}, nil
		}
		slog.ErrorContext(ctx, "failed to list endpoints from Svix", "error", err, "appID", appID)
		return nil, svixhelper.MapError(err)
	}

	webhooks := make([]*schema.Webhook, 0, len(endpoints.Data))
	for _, endpoint := range endpoints.Data {
		webhooks = append(webhooks, &schema.Webhook{
			ID:         endpoint.Id,
			URL:        endpoint.Url,
			EventTypes: endpoint.FilterTypes,
			CreatedAt:  schema.Timestamp(endpoint.CreatedAt),
			UpdatedAt:  schema.Timestamp(endpoint.UpdatedAt),
		})
	}

	return webhooks, nil
}
