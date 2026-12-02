package messagelookup

import (
	"context"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/svix/svix-webhooks/go/models"

	svixhelper "github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/svix"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/svix/svixtest"
)

var appID = externalid.DeriveOrganizationID("org_test").String()

var sentAt = time.Date(2026, time.November, 26, 8, 0, 0, 0, time.UTC)

// givenDelivery is msg_1, sent to ep_1 (failed once, then delivered) and to
// ep_2 (delivered at once), and msg_2, sent to ep_2 only. payload is msg_1's.
func givenDelivery(t *testing.T, payload map[string]any) *svixtest.Server {
	t.Helper()

	fake := svixtest.New(t, appID)
	fake.AddEndpoint(models.EndpointOut{Id: "ep_1", Url: "https://example.com/one"})
	fake.AddEndpoint(models.EndpointOut{Id: "ep_2", Url: "https://example.com/two"})
	fake.AddMessage(models.MessageOut{Id: "msg_1", EventType: "com.kaiten.instance.v1.created", EventId: new("evt_1"), Payload: payload, Timestamp: sentAt})
	fake.AddMessage(models.MessageOut{Id: "msg_2", EventType: "com.kaiten.license.v1.created", Payload: map[string]any{"name": "LICENSE_CREATED"}, Timestamp: sentAt.Add(time.Minute)})
	fake.AddDelivery("ep_1", svixtest.Delivery{MsgID: "msg_1", Status: models.MESSAGESTATUS_SUCCESS})
	fake.AddDelivery("ep_2", svixtest.Delivery{MsgID: "msg_1", Status: models.MESSAGESTATUS_SUCCESS})
	fake.AddDelivery("ep_2", svixtest.Delivery{MsgID: "msg_2", Status: models.MESSAGESTATUS_SUCCESS})
	fake.AddAttempt(models.MessageAttemptOut{Id: "atmpt_1a", EndpointId: "ep_1", MsgId: "msg_1", Status: models.MESSAGESTATUS_FAIL, ResponseStatusCode: 503, Timestamp: sentAt.Add(time.Second)})
	fake.AddAttempt(models.MessageAttemptOut{Id: "atmpt_1b", EndpointId: "ep_1", MsgId: "msg_1", Status: models.MESSAGESTATUS_SUCCESS, ResponseStatusCode: 200, Timestamp: sentAt.Add(time.Hour)})
	fake.AddAttempt(models.MessageAttemptOut{Id: "atmpt_2a", EndpointId: "ep_2", MsgId: "msg_1", Status: models.MESSAGESTATUS_SUCCESS, ResponseStatusCode: 200, Timestamp: sentAt.Add(2 * time.Second)})
	fake.AddAttempt(models.MessageAttemptOut{Id: "atmpt_2b", EndpointId: "ep_2", MsgId: "msg_2", Status: models.MESSAGESTATUS_SUCCESS, ResponseStatusCode: 200, Timestamp: sentAt.Add(time.Minute + time.Second)})
	return fake
}

func attemptIDs(attempts []models.MessageAttemptOut) []string {
	ids := make([]string, 0, len(attempts))
	for _, attempt := range attempts {
		ids = append(ids, attempt.Id)
	}
	return ids
}

var eventPayload = map[string]any{"name": "INSTANCE_CREATED", "type": "com.kaiten.instance.v1.created", "data": map[string]any{"slug": "acme"}}

func TestLocate(t *testing.T) {
	t.Parallel()
	ctx := context.Background()

	t.Run("a delivered message carries its payload and only this endpoint's attempts", func(t *testing.T) {
		t.Parallel()
		fake := givenDelivery(t, eventPayload)

		located, err := Locate(ctx, fake.Client(), appID, "ep_1", "msg_1")

		require.NoError(t, err)
		assert.Equal(t, "ep_1", located.Endpoint.Id)
		require.NotNil(t, located.Message)
		assert.Equal(t, "evt_1", *located.Message.EventId)
		assert.True(t, located.PayloadAvailable())
		assert.Equal(t, []string{"atmpt_1b", "atmpt_1a"}, attemptIDs(located.Attempts), "newest first, ep_2's left out")

		requests := fake.Requests()
		require.Len(t, requests, 3)
		assert.Equal(t, "GET /attempt/msg/msg_1", requests[1].String())
		assert.Equal(t, "ep_1", requests[1].Query.Get("endpoint_id"))
		assert.Equal(t, "true", requests[1].Query.Get("with_content"), "the attempts' response text is read")
		assert.Equal(t, "GET /msg/msg_1", requests[2].String())
		assert.Equal(t, "true", requests[2].Query.Get("with_content"), "the payload is asked for, not left to Svix's default")
	})

	t.Run("a message whose payload expired is located without it", func(t *testing.T) {
		t.Parallel()
		fake := givenDelivery(t, map[string]any{"expired": true})

		located, err := Locate(ctx, fake.Client(), appID, "ep_1", "msg_1")

		require.NoError(t, err)
		require.NotNil(t, located.Message)
		assert.False(t, located.PayloadAvailable())
		assert.Len(t, located.Attempts, 2)
	})

	t.Run("a message Svix no longer has, whose attempts it still lists, is located without it", func(t *testing.T) {
		t.Parallel()
		fake := givenDelivery(t, eventPayload)
		fake.Force("GET /msg/msg_1", http.StatusNotFound, "")

		located, err := Locate(ctx, fake.Client(), appID, "ep_1", "msg_1")

		require.NoError(t, err)
		assert.Nil(t, located.Message)
		assert.False(t, located.PayloadAvailable())
		assert.Len(t, located.Attempts, 2)
	})

	t.Run("a message Svix has no trace of is not found", func(t *testing.T) {
		t.Parallel()
		fake := givenDelivery(t, eventPayload)

		_, err := Locate(ctx, fake.Client(), appID, "ep_1", "msg_unknown")

		require.ErrorIs(t, err, ErrMessageNotFound)
	})

	t.Run("a message queued for the endpoint, not yet attempted, is located with no attempt", func(t *testing.T) {
		t.Parallel()
		fake := givenDelivery(t, eventPayload)
		fake.AddMessage(models.MessageOut{Id: "msg_3", EventType: "com.kaiten.instance.v1.created", Payload: eventPayload, Timestamp: sentAt.Add(time.Hour)})
		fake.AddDelivery("ep_1", svixtest.Delivery{MsgID: "msg_3", Status: models.MESSAGESTATUS_PENDING})

		located, err := Locate(ctx, fake.Client(), appID, "ep_1", "msg_3")

		require.NoError(t, err)
		assert.NotNil(t, located.Attempts)
		assert.Empty(t, located.Attempts)
		assert.True(t, located.PayloadAvailable())
		assert.Equal(t, "GET /msg/msg_3/endpoint", fake.RequestLines()[3])
	})

	t.Run("a message sent to other endpoints only was not delivered to this one", func(t *testing.T) {
		t.Parallel()
		fake := givenDelivery(t, eventPayload)

		_, err := Locate(ctx, fake.Client(), appID, "ep_1", "msg_2")

		require.ErrorIs(t, err, ErrNotDelivered)
	})

	t.Run("the endpoint is found among the message's destinations on a later page", func(t *testing.T) {
		t.Parallel()
		fake := svixtest.New(t, appID)
		fake.AddMessage(models.MessageOut{Id: "msg_1", EventType: "com.kaiten.instance.v1.created", Payload: eventPayload, Timestamp: sentAt})
		for i := range 105 {
			id := fmt.Sprintf("ep_%03d", i)
			fake.AddEndpoint(models.EndpointOut{Id: id, Url: "https://example.com/" + id})
			fake.AddDelivery(id, svixtest.Delivery{MsgID: "msg_1", Status: models.MESSAGESTATUS_PENDING})
		}

		located, err := Locate(ctx, fake.Client(), appID, "ep_104", "msg_1")

		require.NoError(t, err)
		assert.Empty(t, located.Attempts)
		assert.Equal(t, []string{
			"GET /endpoint/ep_104",
			"GET /attempt/msg/msg_1",
			"GET /msg/msg_1",
			"GET /msg/msg_1/endpoint",
			"GET /msg/msg_1/endpoint",
		}, fake.RequestLines())
	})

	t.Run("an endpoint addressed by its uid is matched by its id", func(t *testing.T) {
		t.Parallel()
		fake := svixtest.New(t, appID)
		fake.AddEndpoint(models.EndpointOut{Id: "ep_1", Uid: new("kaiten-onboarding"), Url: "https://example.com/one"})
		fake.AddMessage(models.MessageOut{Id: "msg_1", EventType: "com.kaiten.instance.v1.created", Payload: eventPayload, Timestamp: sentAt})
		fake.AddMessage(models.MessageOut{Id: "msg_queued", EventType: "com.kaiten.instance.v1.created", Payload: eventPayload, Timestamp: sentAt.Add(time.Hour)})
		fake.AddDelivery("ep_1", svixtest.Delivery{MsgID: "msg_1", Status: models.MESSAGESTATUS_SUCCESS})
		fake.AddDelivery("ep_1", svixtest.Delivery{MsgID: "msg_queued", Status: models.MESSAGESTATUS_PENDING})
		fake.AddAttempt(models.MessageAttemptOut{Id: "atmpt_1", EndpointId: "ep_1", MsgId: "msg_1", Status: models.MESSAGESTATUS_SUCCESS, ResponseStatusCode: 200, Timestamp: sentAt.Add(time.Second)})

		queued, err := Locate(ctx, fake.Client(), appID, "kaiten-onboarding", "msg_queued")

		require.NoError(t, err, "queued for the endpoint, so located, not NotDelivered")
		assert.Equal(t, "ep_1", queued.Endpoint.Id)
		assert.Empty(t, queued.Attempts)

		attempted, err := Locate(ctx, fake.Client(), appID, "kaiten-onboarding", "msg_1")

		require.NoError(t, err)
		assert.Equal(t, []string{"atmpt_1"}, attemptIDs(attempted.Attempts))
		for _, request := range fake.Requests() {
			if request.Query.Has("endpoint_id") {
				assert.Equal(t, "ep_1", request.Query.Get("endpoint_id"), "the id, never the uid: %s", request)
			}
		}
	})

	t.Run("a server that ignores endpoint_id cannot pass another endpoint's attempts off as this one's", func(t *testing.T) {
		t.Parallel()
		fake := givenDelivery(t, eventPayload)
		fake.IgnoreQuery("endpoint_id")

		_, err := Locate(ctx, fake.Client(), appID, "ep_1", "msg_2")

		require.ErrorIs(t, err, ErrNotDelivered, "msg_2's only attempt is ep_2's")

		located, err := Locate(ctx, fake.Client(), appID, "ep_1", "msg_1")

		require.NoError(t, err)
		assert.Equal(t, []string{"atmpt_1b", "atmpt_1a"}, attemptIDs(located.Attempts), "ep_2's attempt at msg_1 left out")
	})

	t.Run("an unknown endpoint is not found, and nothing else is asked", func(t *testing.T) {
		t.Parallel()
		fake := givenDelivery(t, eventPayload)

		_, err := Locate(ctx, fake.Client(), appID, "ep_unknown", "msg_1")

		require.ErrorIs(t, err, ErrWebhookNotFound)
		assert.Equal(t, []string{"GET /endpoint/ep_unknown"}, fake.RequestLines())
	})

	for _, request := range []string{"GET /endpoint/ep_1", "GET /attempt/msg/msg_3", "GET /msg/msg_3", "GET /msg/msg_3/endpoint"} {
		t.Run("a Svix failure is an error, not an answer: "+request, func(t *testing.T) {
			t.Parallel()
			fake := givenDelivery(t, eventPayload)
			fake.AddMessage(models.MessageOut{Id: "msg_3", EventType: "com.kaiten.instance.v1.created", Payload: eventPayload, Timestamp: sentAt.Add(time.Hour)})
			fake.AddDelivery("ep_1", svixtest.Delivery{MsgID: "msg_3", Status: models.MESSAGESTATUS_PENDING})
			// The failure's body holds "404", as a URL holding the
			// application id may: it is still not a not-found.
			fake.Force(request, http.StatusInternalServerError, `{"code":"500","detail":"down at /app/404/msg"}`)

			_, err := Locate(ctx, fake.Client(), appID, "ep_1", "msg_3")

			require.Error(t, err)
			assert.NotErrorIs(t, err, ErrWebhookNotFound)
			assert.NotErrorIs(t, err, ErrMessageNotFound)
			assert.NotErrorIs(t, err, ErrNotDelivered)
			assert.Equal(t, http.StatusInternalServerError, svixhelper.Status(err))
		})
	}
}

func TestPayloadGone(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		payload map[string]any
		want    bool
	}{
		{name: "absent", payload: nil, want: true},
		{name: "empty", payload: map[string]any{}, want: true},
		{name: "the expired marker", payload: map[string]any{"expired": true}, want: true},
		{name: "an event", payload: eventPayload, want: false},
		{name: "an event that says it did not expire", payload: map[string]any{"expired": false}, want: false},
		{name: "an event with an expired field among others", payload: map[string]any{"expired": true, "name": "LICENSE_EXPIRED"}, want: false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			assert.Equal(t, tt.want, payloadGone(tt.payload))
		})
	}
}
