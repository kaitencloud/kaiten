package svix

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/svix/svix-webhooks/go/models"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/schema"
)

func TestMapMessageStatus(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name string
		in   models.MessageStatus
		want schema.WebhookDeliveryStatus
	}{
		{name: "a delivered message reports success", in: models.MESSAGESTATUS_SUCCESS, want: schema.WebhookDeliveryStatusSuccess},
		{name: "a queued message reports pending", in: models.MESSAGESTATUS_PENDING, want: schema.WebhookDeliveryStatusPending},
		{name: "an exhausted message reports fail", in: models.MESSAGESTATUS_FAIL, want: schema.WebhookDeliveryStatusFail},
		{name: "a canceled message reports fail", in: models.MESSAGESTATUS_CANCELED, want: schema.WebhookDeliveryStatusFail},
		{name: "an in-flight message reports sending", in: models.MESSAGESTATUS_SENDING, want: schema.WebhookDeliveryStatusSending},
		{name: "unrecognized value falls back to pending", in: models.MessageStatus(99), want: schema.WebhookDeliveryStatusPending},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			assert.Equal(t, tt.want, MapMessageStatus(tt.in))
		})
	}
}

func TestMapTriggerType(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name string
		in   models.MessageAttemptTriggerType
		want schema.WebhookTriggerType
	}{
		{name: "a first attempt or an automatic retry is scheduled", in: models.MESSAGEATTEMPTTRIGGERTYPE_SCHEDULED, want: schema.WebhookTriggerScheduled},
		{name: "a resend is manual", in: models.MESSAGEATTEMPTTRIGGERTYPE_MANUAL, want: schema.WebhookTriggerManual},
		{name: "unrecognized value falls back to scheduled", in: models.MessageAttemptTriggerType(99), want: schema.WebhookTriggerScheduled},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			assert.Equal(t, tt.want, MapTriggerType(tt.in))
		})
	}
}

func TestMapAttempt(t *testing.T) {
	t.Parallel()

	paris := time.FixedZone("Europe/Paris", 3600)
	got := MapAttempt(models.MessageAttemptOut{
		Id:                 "atmpt_1",
		EndpointId:         "ep_1",
		MsgId:              "msg_1",
		Timestamp:          time.Date(2026, time.November, 26, 10, 0, 0, 0, paris),
		Status:             models.MESSAGESTATUS_FAIL,
		ResponseStatusCode: 503,
		Response:           "upstream unavailable",
		ResponseDurationMs: 5002,
		TriggerType:        models.MESSAGEATTEMPTTRIGGERTYPE_MANUAL,
		Url:                "https://example.com/hook",
	})

	assert.Equal(t, schema.WebhookAttempt{
		ID:                 "atmpt_1",
		Timestamp:          time.Date(2026, time.November, 26, 9, 0, 0, 0, time.UTC),
		Status:             schema.WebhookDeliveryStatusFail,
		ResponseStatusCode: 503,
		Response:           "upstream unavailable",
		ResponseDurationMs: 5002,
		TriggerType:        schema.WebhookTriggerManual,
	}, got)
}
