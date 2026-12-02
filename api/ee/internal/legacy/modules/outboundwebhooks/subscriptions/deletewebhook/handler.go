package deletewebhook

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

func (h *Handler) Handle(ctx context.Context, webhookID string) error {
	if !schema.ValidSvixID(webhookID) {
		return kaitenerrors.Validation("DeleteWebhook.InvalidWebhookID", "webhookId must be a webhook id, such as ep_2abc")
	}

	p, ok := principal.FromContext(ctx)
	if !ok {
		return kaitenerrors.Unauthorized("DeleteWebhook.MissingPrincipal", "no authenticated caller in context")
	}

	appID := externalid.DeriveOrganizationID(p.ExternalOrganizationID).String()

	if err := h.svixClient.Endpoint.Delete(ctx, appID, webhookID); err != nil {
		slog.ErrorContext(ctx, "failed to delete endpoint in Svix", "error", err, "appID", appID, "webhookID", webhookID)
		return svixhelper.MapError(err)
	}

	return nil
}
