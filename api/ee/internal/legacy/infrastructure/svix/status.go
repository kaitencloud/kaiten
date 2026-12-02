package svix

import (
	"github.com/svix/svix-webhooks/go/models"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/schema"
)

// MapMessageStatus converts a Svix MessageStatus to our WebhookDeliveryStatus enum.
func MapMessageStatus(status models.MessageStatus) schema.WebhookDeliveryStatus {
	switch status {
	case models.MESSAGESTATUS_SUCCESS:
		return schema.WebhookDeliveryStatusSuccess
	case models.MESSAGESTATUS_PENDING:
		return schema.WebhookDeliveryStatusPending
	case models.MESSAGESTATUS_FAIL:
		return schema.WebhookDeliveryStatusFail
	case models.MESSAGESTATUS_CANCELED:
		// A canceled message will never be delivered. Only a transformation
		// that cancels the dispatch produces one, and none of ours does today.
		return schema.WebhookDeliveryStatusFail
	case models.MESSAGESTATUS_SENDING:
		return schema.WebhookDeliveryStatusSending
	default:
		return schema.WebhookDeliveryStatusPending
	}
}

// MapTriggerType converts the reason Svix gives for a delivery attempt to our
// WebhookTriggerType. Anything Svix might add later reads as scheduled, the
// reason of every attempt nobody asked for.
func MapTriggerType(triggerType models.MessageAttemptTriggerType) schema.WebhookTriggerType {
	if triggerType == models.MESSAGEATTEMPTTRIGGERTYPE_MANUAL {
		return schema.WebhookTriggerManual
	}
	return schema.WebhookTriggerScheduled
}

// MapAttempt converts a Svix delivery attempt to our WebhookAttempt, response
// text included: a caller that must not return it clears it.
func MapAttempt(attempt models.MessageAttemptOut) schema.WebhookAttempt {
	return schema.WebhookAttempt{
		ID:                 attempt.Id,
		Timestamp:          attempt.Timestamp.UTC(),
		Status:             MapMessageStatus(attempt.Status),
		ResponseStatusCode: int(attempt.ResponseStatusCode),
		Response:           attempt.Response,
		ResponseDurationMs: attempt.ResponseDurationMs,
		TriggerType:        MapTriggerType(attempt.TriggerType),
	}
}
