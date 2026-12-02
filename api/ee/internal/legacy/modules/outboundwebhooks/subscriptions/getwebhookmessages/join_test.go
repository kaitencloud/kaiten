package getwebhookmessages

import (
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/svix/svix-webhooks/go/models"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/schema"
)

var t0 = time.Date(2026, time.November, 26, 8, 0, 0, 0, time.UTC)

func at(seconds int) time.Time { return t0.Add(time.Duration(seconds) * time.Second) }

func message(id string, created int, status models.MessageStatus) models.EndpointMessageOut {
	return models.EndpointMessageOut{Id: id, EventType: "com.kaiten.instance.v1.created", Timestamp: at(created), Status: status}
}

func attempt(id, msgID string, made int, status models.MessageStatus, code int16) models.MessageAttemptOut {
	return models.MessageAttemptOut{
		Id: id, MsgId: msgID, EndpointId: "ep_1", Timestamp: at(made), Status: status,
		ResponseStatusCode: code, Response: "body of " + id, ResponseDurationMs: 10,
	}
}

// counts is each entry's attempt count and last attempt id, "-" for absent.
func counts(entries []schema.WebhookMessage) map[string]string {
	got := make(map[string]string, len(entries))
	for _, entry := range entries {
		switch {
		case entry.AttemptCount == nil:
			got[entry.MessageID] = "-"
		case entry.LastAttempt == nil:
			got[entry.MessageID] = "0"
		default:
			got[entry.MessageID] = fmt.Sprintf("%d %s", *entry.AttemptCount, entry.LastAttempt.ID)
		}
	}
	return got
}

func TestJoin(t *testing.T) {
	t.Parallel()

	// Newest first, as Svix lists them.
	messages := []models.EndpointMessageOut{
		message("msg_c", 300, models.MESSAGESTATUS_PENDING),
		message("msg_b", 200, models.MESSAGESTATUS_SUCCESS),
		message("msg_a", 100, models.MESSAGESTATUS_FAIL),
	}

	tests := []struct {
		name   string
		window *attemptWindow
		want   map[string]string
	}{
		{
			name:   "without a window, no message has attempt fields",
			window: nil,
			want:   map[string]string{"msg_c": "-", "msg_b": "-", "msg_a": "-"},
		},
		{
			name: "a full listing counts every message, interleaved attempts grouped, a queued one at 0",
			window: &attemptWindow{done: true, attempts: []models.MessageAttemptOut{
				attempt("at_6", "msg_b", 260, models.MESSAGESTATUS_SUCCESS, 200),
				attempt("at_5", "msg_a", 250, models.MESSAGESTATUS_FAIL, 503),
				attempt("at_4", "msg_b", 230, models.MESSAGESTATUS_FAIL, 500),
				attempt("at_3", "msg_a", 150, models.MESSAGESTATUS_FAIL, 503),
				attempt("at_2", "msg_b", 210, models.MESSAGESTATUS_FAIL, 500),
				attempt("at_1", "msg_a", 101, models.MESSAGESTATUS_FAIL, 503),
			}},
			want: map[string]string{"msg_c": "0", "msg_b": "3 at_6", "msg_a": "3 at_5"},
		},
		{
			name: "a listing cut short counts only messages newer than its oldest attempt",
			window: &attemptWindow{attempts: []models.MessageAttemptOut{
				attempt("at_3", "msg_c", 310, models.MESSAGESTATUS_FAIL, 503),
				attempt("at_2", "msg_b", 250, models.MESSAGESTATUS_SUCCESS, 200),
				attempt("at_1", "msg_b", 200, models.MESSAGESTATUS_FAIL, 500),
			}},
			// msg_b was created at 200, the oldest attempt read: a tie
			// proves nothing, so it is not counted.
			want: map[string]string{"msg_c": "1 at_3", "msg_b": "-", "msg_a": "-"},
		},
		{
			name: "a manual resend of an old message does not make its count complete",
			window: &attemptWindow{attempts: []models.MessageAttemptOut{
				attempt("at_9", "msg_a", 400, models.MESSAGESTATUS_SUCCESS, 200),
				attempt("at_8", "msg_c", 350, models.MESSAGESTATUS_FAIL, 503),
				attempt("at_7", "msg_b", 250, models.MESSAGESTATUS_SUCCESS, 200),
			}},
			want: map[string]string{"msg_c": "1 at_8", "msg_b": "-", "msg_a": "-"},
		},
		{
			name:   "a listing cut short with nothing read proves nothing",
			window: &attemptWindow{},
			want:   map[string]string{"msg_c": "-", "msg_b": "-", "msg_a": "-"},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			entries := join(messages, tt.window)

			assert.Equal(t, tt.want, counts(entries))
			assert.Equal(t, []string{"msg_c", "msg_b", "msg_a"}, []string{entries[0].MessageID, entries[1].MessageID, entries[2].MessageID}, "Svix's order is kept")
		})
	}
}

func TestJoin_Entry(t *testing.T) {
	t.Parallel()

	retryAt := at(900)
	pending := message("msg_1", 100, models.MESSAGESTATUS_PENDING)
	pending.EventId = new("evt_1")
	pending.NextAttempt = &retryAt
	pending.Payload = map[string]any{"never": "copied"}

	entries := join([]models.EndpointMessageOut{pending}, &attemptWindow{done: true, attempts: []models.MessageAttemptOut{
		attempt("at_1", "msg_1", 110, models.MESSAGESTATUS_FAIL, 503),
	}})

	assert.Equal(t, []schema.WebhookMessage{{
		MessageID:    "msg_1",
		EventID:      "evt_1",
		EventType:    "com.kaiten.instance.v1.created",
		Timestamp:    at(100),
		Status:       schema.WebhookDeliveryStatusPending,
		NextAttempt:  &retryAt,
		AttemptCount: new(1),
		LastAttempt: &schema.WebhookAttempt{
			ID: "at_1", Timestamp: at(110), Status: schema.WebhookDeliveryStatusFail,
			ResponseStatusCode: 503, ResponseDurationMs: 10, TriggerType: schema.WebhookTriggerScheduled,
		},
	}}, entries, "failed once, retry scheduled: pending with its next attempt, and no response text in a list")
}

func TestJoin_NoMessageIsAnEmptyList(t *testing.T) {
	t.Parallel()

	entries := join(nil, nil)

	assert.NotNil(t, entries)
	assert.Empty(t, entries)
}

func TestSummarize(t *testing.T) {
	t.Parallel()

	entries := []schema.WebhookMessage{
		{Status: schema.WebhookDeliveryStatusSuccess},
		{Status: schema.WebhookDeliveryStatusSuccess},
		{Status: schema.WebhookDeliveryStatusFail},
		{Status: schema.WebhookDeliveryStatusPending},
		{Status: schema.WebhookDeliveryStatusSending},
	}

	assert.Equal(t, schema.WebhookMessagesSummary{Total: 5, Delivered: 2, Failed: 1, Pending: 2}, summarize(entries))
	assert.Equal(t, schema.WebhookMessagesSummary{}, summarize(nil))
}
