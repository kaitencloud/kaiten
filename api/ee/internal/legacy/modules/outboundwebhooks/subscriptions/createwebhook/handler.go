package createwebhook

import (
	"context"
	"fmt"
	"log/slog"
	"net/url"
	"strings"

	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	svix "github.com/svix/svix-webhooks/go"
	"github.com/svix/svix-webhooks/go/models"

	svixhelper "github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/svix"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/chatformat"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/schema"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
)

type Handler struct {
	svixClient *svix.Svix
}

func NewHandler(svixClient *svix.Svix) *Handler {
	return &Handler{svixClient: svixClient}
}

func (h *Handler) Handle(ctx context.Context, command *Command) (*schema.Webhook, error) {
	if command.URL == "" {
		return nil, kaitenerrors.Validation("CreateWebhook.MissingURL", "url is required")
	}
	if len(command.EventTypes) == 0 {
		return nil, kaitenerrors.Validation("CreateWebhook.MissingEventTypes", "eventTypes is required")
	}
	if invalid := schema.InvalidEventTypes(command.EventTypes); len(invalid) > 0 {
		return nil, kaitenerrors.Validation("CreateWebhook.InvalidEventTypes",
			fmt.Sprintf("eventTypes must be event types as the Kaiten API publishes them, e.g. com.kaiten.license.v1.created; got %s", strings.Join(invalid, ", ")))
	}

	p, ok := principal.FromContext(ctx)
	if !ok {
		return nil, kaitenerrors.Unauthorized("CreateWebhook.MissingPrincipal", "no authenticated caller in context")
	}

	// The (internal) organization id is used as the Svix application id --
	// same convention kaiten's own webhook delivery worker and svix
	// provisioning use, so all three land in the same Svix application.
	appID := externalid.DeriveOrganizationID(p.ExternalOrganizationID).String()
	slog.InfoContext(ctx, "creating webhook endpoint in Svix", "appID", appID, "urlHost", redactedURLHost(command.URL), "eventTypes", command.EventTypes)

	endpoint, err := h.svixClient.Endpoint.Create(ctx, appID, models.EndpointIn{
		Url:         command.URL,
		FilterTypes: command.EventTypes,
	}, nil)
	if err != nil {
		slog.ErrorContext(ctx, "failed to create endpoint in Svix",
			"error", err, "svixResponse", svixhelper.ResponseBody(err), "appID", appID, "urlHost", redactedURLHost(command.URL))
		return nil, svixhelper.MapError(err)
	}

	if err := chatformat.Apply(ctx, h.svixClient, appID, endpoint.Id, command.URL); err != nil {
		service, _ := chatformat.For(command.URL)
		slog.ErrorContext(ctx, "failed to apply chat transformer", "service", service, "error", err, "endpointID", endpoint.Id)
		return nil, svixhelper.MapError(err)
	}

	return &schema.Webhook{
		ID:         endpoint.Id,
		URL:        endpoint.Url,
		EventTypes: endpoint.FilterTypes,
		CreatedAt:  schema.Timestamp(endpoint.CreatedAt),
		UpdatedAt:  schema.Timestamp(endpoint.UpdatedAt),
	}, nil
}

// redactedURLHost returns scheme://host for logging, never the full URL.
// A webhook target URL doubles as a bearer credential for services like
// Slack's incoming-webhooks endpoint (the path segment IS the secret), so
// the full URL must never reach log aggregation — see sibling handlers
// (e.g. updatewebhook), which already log only the stored webhookID.
func redactedURLHost(rawURL string) string {
	parsed, err := url.Parse(rawURL)
	if err != nil || parsed.Host == "" {
		return "invalid-url"
	}
	return parsed.Scheme + "://" + parsed.Host
}
