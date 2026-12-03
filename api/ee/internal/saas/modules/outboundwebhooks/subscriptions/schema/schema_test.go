package schema

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestInvalidEventTypes(t *testing.T) {
	t.Parallel()

	// Every shape the Kaiten API publishes: a resource, a sub-resource, a
	// two-word resource, a two-word action.
	valid := []string{
		"com.kaiten.license.v1.created",
		"com.kaiten.license.entitlement.v1.assigned",
		"com.kaiten.license_family.v1.created",
		"com.kaiten.feature_flag.v1.updated",
		"com.kaiten.instance.v1.status_changed",
		"com.kaiten.instance.entitlement.v1.value_get",
	}
	assert.Empty(t, InvalidEventTypes(valid))

	// The names the console sent before subscriptions spoke types, and near
	// misses that Svix would take as filters matching nothing.
	invalid := []string{
		"CUSTOMER_CREATION",
		"LICENSE_CREATED",
		"",
		"com.kaiten.License.v1.created",
		"com.kaiten.license.created",
		"com.kaiten.license.v0.created",
		"org.example.license.v1.created",
		"com.kaiten.license.v1.created ",
	}
	assert.Equal(t, invalid, InvalidEventTypes(append(valid, invalid...)))
}

func TestValidSvixID(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name string
		id   string
		want bool
	}{
		{name: "an endpoint id", id: "ep_2abc", want: true},
		{name: "a message id", id: "msg_2xyz", want: true},
		{name: "a uuid", id: "0d6c6b8e-6a52-4e6e-9c63-2b5c4a0f9e11", want: true},
		{name: "an endpoint uid", id: "kaiten-onboarding", want: true},
		{name: "dots, dashes and colons", id: "a.b-c:d", want: true},
		{name: "the longest id", id: "a" + strings.Repeat("b", 127), want: true},
		{name: "empty", id: "", want: false},
		{name: "a parent segment", id: "..", want: false},
		{name: "a slash", id: "a/b", want: false},
		{name: "a query", id: "a?x=1", want: false},
		{name: "a percent-encoded character", id: "a%3Fb", want: false},
		{name: "a space", id: "a b", want: false},
		{name: "a fragment", id: "a#b", want: false},
		{name: "one character too long", id: "a" + strings.Repeat("b", 128), want: false},
		{name: "a leading underscore", id: "_ep", want: false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			assert.Equal(t, tt.want, ValidSvixID(tt.id))
		})
	}
}

func TestValidMessageID(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name string
		id   string
		want bool
	}{
		{name: "a message id", id: "msg_2xyz", want: true},
		{name: "a message's event id is not its message id", id: "0d6c6b8e-6a52-4e6e-9c63-2b5c4a0f9e11", want: false},
		{name: "an endpoint id", id: "ep_2abc", want: false},
		{name: "the prefix alone is still an id", id: "msg_", want: true},
		{name: "the prefix with a path", id: "msg_1/attempt", want: false},
		{name: "the prefix with a query", id: "msg_1?with_content=true", want: false},
		{name: "empty", id: "", want: false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			assert.Equal(t, tt.want, ValidMessageID(tt.id))
		})
	}
}

// The history's per-attempt fields are additive: an entry that has none of them
// marshals exactly as it did before they existed, and one that has them names
// them as the console reads them.
func TestWebhookHistoryEntryJSON(t *testing.T) {
	t.Parallel()

	date := time.Date(2026, time.November, 26, 8, 59, 59, 0, time.UTC)

	t.Run("without the attempt fields", func(t *testing.T) {
		t.Parallel()

		got, err := json.Marshal(WebhookHistoryEntry{
			Date:      date,
			HookID:    "ep_1",
			HookURL:   "https://example.com/hook",
			EventType: "com.kaiten.instance.v1.created",
			Status:    WebhookDeliveryStatusPending,
		})

		require.NoError(t, err)
		assert.JSONEq(t, `{
			"date": "2026-11-26T08:59:59Z",
			"hookId": "ep_1",
			"hookUrl": "https://example.com/hook",
			"eventType": "com.kaiten.instance.v1.created",
			"status": "pending"
		}`, string(got))
	})

	t.Run("with the attempt fields", func(t *testing.T) {
		t.Parallel()

		got, err := json.Marshal(WebhookHistoryEntry{
			Date:               date,
			HookID:             "ep_1",
			HookURL:            "https://example.com/hook",
			EventType:          "com.kaiten.instance.v1.created",
			Status:             WebhookDeliveryStatusSuccess,
			ResponseStatusCode: 200,
			ResponseStatusText: "ok",
			MessageID:          "msg_1",
			AttemptID:          "atmpt_1",
			ResponseDurationMs: 84,
			TriggerType:        WebhookTriggerManual,
		})

		require.NoError(t, err)
		assert.JSONEq(t, `{
			"date": "2026-11-26T08:59:59Z",
			"hookId": "ep_1",
			"hookUrl": "https://example.com/hook",
			"eventType": "com.kaiten.instance.v1.created",
			"status": "success",
			"responseStatusCode": 200,
			"responseStatusText": "ok",
			"messageId": "msg_1",
			"attemptId": "atmpt_1",
			"responseDurationMs": 84,
			"triggerType": "manual"
		}`, string(got))
	})
}

func TestTimestamp(t *testing.T) {
	t.Parallel()

	paris := time.FixedZone("CET", 3600)

	assert.Equal(t, "2026-11-26T08:59:58.123456Z", Timestamp(time.Date(2026, time.November, 26, 9, 59, 58, 123456000, paris)), "in UTC, with the fraction Svix sent")
	assert.Equal(t, "2026-11-26T08:59:58Z", Timestamp(time.Date(2026, time.November, 26, 8, 59, 58, 0, time.UTC)), "no fraction when there is none")

	// The format is the one encoding/json gives a time.Time, so a Webhook and
	// a history entry carry their timestamps alike.
	at := time.Date(2026, time.November, 26, 8, 59, 58, 120000000, paris)
	marshalled, err := json.Marshal(at.UTC())
	require.NoError(t, err)
	assert.JSONEq(t, string(marshalled), `"`+Timestamp(at)+`"`)
}
