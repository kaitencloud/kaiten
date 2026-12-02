package getwebhookmessage

import (
	"context"
	"errors"
	"log/slog"

	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	svix "github.com/svix/svix-webhooks/go"

	svixhelper "github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/svix"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/chatformat"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/messagelookup"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/schema"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
)

type Handler struct {
	svixClient *svix.Svix
}

func NewHandler(svixClient *svix.Svix) *Handler {
	return &Handler{svixClient: svixClient}
}

// Handle answers one message's delivery to one webhook endpoint: the event it
// carried, while Svix still has it, and every attempt that endpoint received.
//
// An expired payload is a normal state of an old delivery, not an error: the
// answer is a 200 with payloadAvailable false. The payload and the endpoint's
// responses are customer data, so the read is logged by ids, and nothing here
// ever logs their content.
func (h *Handler) Handle(ctx context.Context, webhookID, messageID string) (*schema.WebhookMessageDetail, error) {
	if !schema.ValidSvixID(webhookID) {
		return nil, kaitenerrors.Validation("GetWebhookMessage.InvalidWebhookID", "webhookId must be a webhook id, such as ep_2abc")
	}
	if !schema.ValidMessageID(messageID) {
		return nil, kaitenerrors.Validation("GetWebhookMessage.InvalidMessageID", "messageId must be a message id, such as msg_2xyz")
	}

	p, ok := principal.FromContext(ctx)
	if !ok {
		return nil, kaitenerrors.Unauthorized("GetWebhookMessage.MissingPrincipal", "no authenticated caller in context")
	}

	appID := externalid.DeriveOrganizationID(p.ExternalOrganizationID).String()

	located, err := messagelookup.Locate(ctx, h.svixClient, appID, webhookID, messageID)
	switch {
	case errors.Is(err, messagelookup.ErrWebhookNotFound):
		return nil, kaitenerrors.NotFound("GetWebhookMessage.WebhookNotFound", "webhook not found")
	case errors.Is(err, messagelookup.ErrMessageNotFound):
		return nil, kaitenerrors.NotFound("GetWebhookMessage.MessageNotFound", "message not found")
	case errors.Is(err, messagelookup.ErrNotDelivered):
		// Also the answer, for a few seconds, about a message published a
		// moment ago that Svix has not yet listed for this endpoint.
		return nil, kaitenerrors.NotFound("GetWebhookMessage.NotDelivered", "this message was not delivered to this webhook")
	case err != nil:
		slog.ErrorContext(ctx, "failed to look up a webhook delivery in Svix", "error", err, "svixResponse", svixhelper.ResponseBody(err), "appID", appID, "webhookID", webhookID, "messageID", messageID)
		if svixhelper.IsRateLimited(err) {
			// The shared Svix key over its rate, not the caller over theirs:
			// a 503 worth retrying, not a 429.
			return nil, kaitenerrors.Wrap(err, kaitenerrors.KindUnavailable, "GetWebhookMessage.Unavailable", "the webhook service is busy; try again shortly")
		}
		return nil, kaitenerrors.Wrap(err, kaitenerrors.KindInternal, "GetWebhookMessage.LookupFailed", "failed to look up the webhook delivery")
	}

	detail := &schema.WebhookMessageDetail{
		MessageID: messageID,
		Attempts:  make([]schema.WebhookAttempt, 0, len(located.Attempts)),
	}
	if message := located.Message; message != nil {
		detail.EventType = message.EventType
		timestamp := message.Timestamp.UTC()
		detail.Timestamp = &timestamp
		if message.EventId != nil {
			detail.EventID = *message.EventId
		}
		if located.PayloadAvailable() {
			detail.PayloadAvailable = true
			detail.Payload = message.Payload
		}
	}
	// What a chat endpoint received is the chat message the transformation
	// built from the payload; the console says so rather than call the
	// payload the body sent.
	detail.ChatService, _ = chatformat.For(located.Endpoint.Url)
	for _, attempt := range located.Attempts {
		detail.Attempts = append(detail.Attempts, svixhelper.MapAttempt(attempt))
	}

	slog.InfoContext(ctx, "webhook delivery read", "subject", p.Subject, "appID", appID, "webhookID", webhookID, "messageID", messageID, "payloadAvailable", detail.PayloadAvailable)

	return detail, nil
}
