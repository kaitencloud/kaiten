package subscriptions

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/ee/internal/outboundwebhooks/delivery"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
)

const (
	resendPath   = "/webhooks/:webhookId/messages/:messageId/resend"
	resendKey    = "Idempotency-Key"
	resendBudget = 30 * time.Second
	resendCode   = "ResendWebhookMessage."
)

type Resender interface {
	Resend(context.Context, delivery.ResendRequest) (delivery.ResendOutcome, error)
}

// RegisterJournaledResend is for the cutover tenant listener only, after Core's
// verified identity and stored grants middleware. Do not register on a route
// that still permits legacy keyless clients. Resender must resolve the current
// human/target again before any new provider effect, with a durable journal and
// fresh paid admission; ingress authorization alone is not that permit.
func RegisterJournaledResend(tenant fiber.Router, resender Resender) {
	tenant.Post(resendPath, func(c fiber.Ctx) error {
		c.Set(fiber.HeaderCacheControl, "no-store")
		p, err := resendActor(c.Context())
		if err != nil {
			return err
		}
		if !p.HasScope(scope.Write(scope.Webhooks)) {
			return apierrors.Forbidden(resendCode+"NotAuthorized", "This caller cannot resend webhook deliveries")
		}
		endpoint, message := c.Params("webhookId"), c.Params("messageId")
		if !endpointID.MatchString(endpoint) {
			return apierrors.Validation(resendCode+"InvalidWebhookID", "webhookId must be a webhook id, such as ep_2abc")
		}
		if !strings.HasPrefix(message, "msg_") || !endpointID.MatchString(message) {
			return apierrors.Validation(resendCode+"InvalidMessageID", "messageId must be a message id, such as msg_2xyz")
		}
		if len(c.Request().URI().QueryString()) != 0 || len(c.BodyRaw()) != 0 {
			return apierrors.Validation(resendCode+"UnexpectedInput", "A resend does not take query or body parameters")
		}
		keys := c.Request().Header.PeekAll(resendKey)
		if len(keys) == 0 {
			return apierrors.Conflict(resendCode+"UpdateRequired", "Update the client to supply a stable Idempotency-Key before resending")
		}
		if len(keys) != 1 || len(keys[0]) != 36 {
			return invalidResendKey()
		}
		key := string(keys[0])
		requestID, err := uuid.Parse(key)
		if err != nil || requestID == uuid.Nil || requestID.String() != key {
			return invalidResendKey()
		}
		if resender == nil {
			return resendUnavailable()
		}
		ctx, cancel := context.WithTimeout(c.Context(), resendBudget)
		defer cancel()
		outcome, err := resender.Resend(ctx, delivery.ResendRequest{
			Actor: p.UserID, Organization: p.OrganizationID, RequestID: requestID,
			Endpoint: endpoint, Message: message,
		})
		return writeResend(c, endpoint, message, outcome, err)
	})
}

func invalidResendKey() error {
	return apierrors.Validation(resendCode+"InvalidRequestId", "Idempotency-Key must be one canonical nonzero UUID")
}

func writeResend(c fiber.Ctx, endpoint, message string, outcome delivery.ResendOutcome, err error) error {
	switch {
	case errors.Is(err, delivery.ErrResendNotAuthorized):
		return apierrors.Forbidden(resendCode+"NotAuthorized", "This caller cannot resend this webhook delivery")
	case errors.Is(err, delivery.ErrResendUnavailable):
		return resendUnavailable()
	case err != nil:
		// The service may have started an effect. Never echo provider errors or
		// suggest a fresh request ID for a result we could not classify.
		return resendIndeterminate()
	}
	switch outcome {
	case delivery.ResendQueued:
		return c.Status(fiber.StatusAccepted).JSON(fiber.Map{"messageId": message, "webhookId": endpoint})
	case delivery.ResendWebhookNotFound:
		return apierrors.NotFound(resendCode+"WebhookNotFound", "webhook not found")
	case delivery.ResendMessageNotFound:
		return apierrors.NotFound(resendCode+"MessageNotFound", "message not found")
	case delivery.ResendNotDelivered:
		return apierrors.NotFound(resendCode+"NotDelivered", "this message was not delivered to this webhook")
	case delivery.ResendNoPayload:
		return apierrors.Conflict(resendCode+"PayloadUnavailable", "this message's payload has expired, so it cannot be resent")
	case delivery.ResendRefused:
		return apierrors.Conflict(resendCode+"Refused", "the webhook service refused to resend this delivery")
	case delivery.ResendIneligible:
		return apierrors.Forbidden("Webhooks.NotEntitled", "This organization's licence does not permit webhook delivery")
	case delivery.ResendRateLimited:
		return apierrors.Unavailable(resendCode+"Unavailable", "the webhook service is busy; try again shortly")
	case delivery.ResendPrecheckUnavailable:
		return resendUnavailable()
	default: // Held or an invalid result is not proof of a no-effect failure.
		return resendIndeterminate()
	}
}

func resendIndeterminate() error {
	return apierrors.Conflict(resendCode+"Indeterminate", "The resend outcome is not resolved. Do not retry with a new request ID")
}

func resendUnavailable() error {
	return apierrors.Unavailable(resendCode+"VerificationUnavailable", "The webhook resend could not be verified")
}
