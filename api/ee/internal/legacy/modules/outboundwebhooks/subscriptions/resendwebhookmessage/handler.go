package resendwebhookmessage

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"

	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	svix "github.com/svix/svix-webhooks/go"

	svixhelper "github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/svix"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/messagelookup"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/schema"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
)

const (
	payloadUnavailable = "this message's payload has expired, so it cannot be resent"
	refused            = "the webhook service refused to resend this delivery"
	unavailable        = "the webhook service is busy; try again shortly"
)

type Handler struct {
	svixClient *svix.Svix
}

func NewHandler(svixClient *svix.Svix) *Handler {
	return &Handler{svixClient: svixClient}
}

// Handle asks Svix to deliver a message again to one webhook endpoint, as a
// manual attempt.
//
// Only a message this endpoint's history shows can be resent: the delivery is
// located first, with the very lookup the detail uses, and a message never
// sent to this endpoint is refused with no Svix write. Without that,
// write:webhooks could replay any past event of the organization to any of its
// endpoints, one created a minute ago included. A message whose payload Svix
// no longer holds is refused too, before asking Svix, whose own answer to that
// is not documented.
//
// Svix refusing the resend itself is answered as a neutral refusal, with no
// claim about its cause, and Svix over its rate (429), on the lookup or on
// the resend, as a 503 worth retrying: the rate is the shared Svix key's, not
// the caller's.
//
// A resend is not counted against the organization's monthly webhook events:
// the licence counts events published, and this republishes nothing, as an
// automatic retry does not.
func (h *Handler) Handle(ctx context.Context, webhookID, messageID string) (*schema.ResendWebhookMessageResponse, error) {
	if !schema.ValidSvixID(webhookID) {
		return nil, kaitenerrors.Validation("ResendWebhookMessage.InvalidWebhookID", "webhookId must be a webhook id, such as ep_2abc")
	}
	if !schema.ValidMessageID(messageID) {
		return nil, kaitenerrors.Validation("ResendWebhookMessage.InvalidMessageID", "messageId must be a message id, such as msg_2xyz")
	}

	p, ok := principal.FromContext(ctx)
	if !ok {
		return nil, kaitenerrors.Unauthorized("ResendWebhookMessage.MissingPrincipal", "no authenticated caller in context")
	}

	appID := externalid.DeriveOrganizationID(p.ExternalOrganizationID).String()

	located, err := messagelookup.Locate(ctx, h.svixClient, appID, webhookID, messageID)
	switch {
	case errors.Is(err, messagelookup.ErrWebhookNotFound):
		return nil, kaitenerrors.NotFound("ResendWebhookMessage.WebhookNotFound", "webhook not found")
	case errors.Is(err, messagelookup.ErrMessageNotFound):
		return nil, kaitenerrors.NotFound("ResendWebhookMessage.MessageNotFound", "message not found")
	case errors.Is(err, messagelookup.ErrNotDelivered):
		return nil, kaitenerrors.NotFound("ResendWebhookMessage.NotDelivered", "this message was not delivered to this webhook")
	case err != nil:
		slog.ErrorContext(ctx, "failed to look up a webhook delivery in Svix before a resend", "error", err, "svixResponse", svixhelper.ResponseBody(err), "appID", appID, "webhookID", webhookID, "messageID", messageID)
		if svixhelper.IsRateLimited(err) {
			return nil, kaitenerrors.Wrap(err, kaitenerrors.KindUnavailable, "ResendWebhookMessage.Unavailable", unavailable)
		}
		return nil, kaitenerrors.Wrap(err, kaitenerrors.KindInternal, "ResendWebhookMessage.ResendFailed", "failed to resend the webhook delivery")
	}

	if !located.PayloadAvailable() {
		return nil, kaitenerrors.Conflict("ResendWebhookMessage.PayloadUnavailable", payloadUnavailable)
	}

	if _, err := h.svixClient.MessageAttempt.Resend(ctx, appID, messageID, webhookID, nil); err != nil {
		if resendErr := classify(ctx, err, appID, webhookID, messageID); resendErr != nil {
			return nil, resendErr
		}
	}

	slog.InfoContext(ctx, "webhook delivery resent", "subject", p.Subject, "appID", appID, "webhookID", webhookID, "messageID", messageID)

	return &schema.ResendWebhookMessageResponse{MessageID: messageID, WebhookID: webhookID}, nil
}

// classify turns a failed resend into the caller's error, by the status Svix
// answered, or into nil for a resend Svix accepted with a body the SDK could
// not decode.
//
// The SDK decodes every 2xx body as JSON and fails on one that is not, a 202
// with no body included. Only a 2xx reaches that decode (any other status is a
// *svix.Error, a transport failure a *url.Error), so a decode error means Svix
// accepted the resend: answering it as a failure would invite the user to
// resend twice.
func classify(ctx context.Context, err error, appID, webhookID, messageID string) error {
	var syntaxErr *json.SyntaxError
	var typeErr *json.UnmarshalTypeError
	if errors.As(err, &syntaxErr) || errors.As(err, &typeErr) {
		slog.WarnContext(ctx, "Svix accepted a resend with a body the SDK could not decode; taking it as accepted", "error", err, "appID", appID, "webhookID", webhookID, "messageID", messageID)
		return nil
	}

	slog.ErrorContext(ctx, "failed to resend a webhook delivery through Svix", "error", err, "svixResponse", svixhelper.ResponseBody(err), "appID", appID, "webhookID", webhookID, "messageID", messageID)
	switch svixhelper.Status(err) {
	case http.StatusNotFound:
		return kaitenerrors.NotFound("ResendWebhookMessage.NotDelivered", "this message was not delivered to this webhook")
	case http.StatusBadRequest, http.StatusConflict, http.StatusUnprocessableEntity:
		// Svix declined this resend. Which of these statuses it gives for
		// which cause -- a payload expired since the check above, an endpoint
		// it disabled, anything else -- is not documented, so the answer
		// names none; the live test records what Svix actually answers.
		return kaitenerrors.Conflict("ResendWebhookMessage.Refused", refused)
	case http.StatusTooManyRequests:
		return kaitenerrors.Wrap(err, kaitenerrors.KindUnavailable, "ResendWebhookMessage.Unavailable", unavailable)
	default:
		return kaitenerrors.Wrap(err, kaitenerrors.KindInternal, "ResendWebhookMessage.ResendFailed", "failed to resend the webhook delivery")
	}
}
