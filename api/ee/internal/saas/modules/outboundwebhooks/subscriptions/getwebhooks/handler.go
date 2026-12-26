package getwebhooks

import (
	"context"
	"log/slog"

	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	svix "github.com/svix/svix-webhooks/go"

	svixhelper "github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/svix"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/outboundwebhooks/subscriptions/schema"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/platform/principal"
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

	// Every endpoint, not Svix's first page of them: the answer has no cursor
	// to ask for the rest with, so what it leaves out no client can reach.
	endpoints, err := svixhelper.ListAllEndpoints(ctx, h.svixClient, appID)
	if err != nil {
		// From the status, not the text: a transport error's text holds the
		// request URL, and with it the application id, which can contain
		// "404". Read as an application that does not exist, it would answer
		// an empty list for a Svix that could not be reached.
		if svixhelper.IsNotFoundStatus(err) {
			// No Svix application yet for this org -- nothing configured.
			return []*schema.Webhook{}, nil
		}
		return nil, failure(ctx, err, appID)
	}

	webhooks := make([]*schema.Webhook, 0, len(endpoints))
	for _, endpoint := range endpoints {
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

// unavailable is the answer to Svix answering 429. Every organization's calls
// go through one Svix key, so the rate exceeded is that key's, not the
// caller's: a 503 worth retrying, not a 429.
const unavailable = "the webhook service is busy; try again shortly"

// failure is the answer to a listing Svix failed, classified by the status
// Svix answered and never by the error text. The cause is logged and withheld
// from the caller: its text can hold the request URL, and with it the
// application id.
func failure(ctx context.Context, err error, appID string) error {
	slog.ErrorContext(ctx, "failed to list endpoints from Svix", "error", err, "svixResponse", svixhelper.ResponseBody(err), "appID", appID)
	if svixhelper.IsRateLimited(err) {
		return kaitenerrors.Wrap(err, kaitenerrors.KindUnavailable, "GetWebhooks.Unavailable", unavailable)
	}
	return kaitenerrors.Wrap(err, kaitenerrors.KindInternal, "GetWebhooks.LookupFailed", "failed to list the webhooks")
}
