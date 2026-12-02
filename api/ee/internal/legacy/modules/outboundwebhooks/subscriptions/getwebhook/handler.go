package getwebhook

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

func (h *Handler) Handle(ctx context.Context, webhookID string) (*schema.Webhook, error) {
	if !schema.ValidSvixID(webhookID) {
		return nil, kaitenerrors.Validation("GetWebhook.InvalidWebhookID", "webhookId must be a webhook id, such as ep_2abc")
	}

	p, ok := principal.FromContext(ctx)
	if !ok {
		return nil, kaitenerrors.Unauthorized("GetWebhook.MissingPrincipal", "no authenticated caller in context")
	}

	appID := externalid.DeriveOrganizationID(p.ExternalOrganizationID).String()

	endpoint, err := h.svixClient.Endpoint.Get(ctx, appID, webhookID)
	if err != nil {
		slog.ErrorContext(ctx, "failed to get endpoint from Svix", "error", err, "appID", appID, "webhookID", webhookID)
		return nil, svixhelper.MapError(err)
	}

	// Svix mints a signing secret for every endpoint at creation, so "no
	// secret" is not a reachable state -- a failure here is a fetch failure.
	// Returning it as an empty string would hand the caller a plausible
	// value that silently fails signature verification on their side.
	secret, err := h.svixClient.Endpoint.GetSecret(ctx, appID, webhookID)
	if err != nil {
		slog.ErrorContext(ctx, "failed to get endpoint secret from Svix", "error", err, "appID", appID, "webhookID", webhookID)
		return nil, svixhelper.MapError(err)
	}

	return &schema.Webhook{
		ID:            endpoint.Id,
		URL:           endpoint.Url,
		EventTypes:    endpoint.FilterTypes,
		SigningSecret: secret.Key,
		CreatedAt:     schema.Timestamp(endpoint.CreatedAt),
		UpdatedAt:     schema.Timestamp(endpoint.UpdatedAt),
	}, nil
}
