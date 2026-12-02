package getwebhookmessage

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	fiberapi "github.com/kaitencloud/kaiten/api/pkg/fiberapi"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/svix/svix-webhooks/go/models"

	svixhelper "github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/svix"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/svix/svixtest"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/schema"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
)

const (
	genericURL = "https://example.com/kaiten-webhook"
	slackURL   = "https://hooks.slack.com/services/test-team/test-bot/fixture"

	// Markers for what must never reach a log line.
	payloadSecret  = "payload-only-customer-data"
	responseSecret = "response-only-endpoint-answer"
)

var (
	testAppID = externalid.DeriveOrganizationID("org_test").String()
	sentAt    = time.Date(2026, time.November, 26, 8, 0, 0, 0, time.UTC)
	payload   = map[string]any{"name": "INSTANCE_CREATED", "type": "com.kaiten.instance.v1.created", "data": map[string]any{"customer": payloadSecret}}
)

func contextWithPrincipal() context.Context {
	return principal.ContextWithPrincipal(context.Background(), &principal.Principal{
		ExternalOrganizationID: "org_test",
		Subject:                "user_test",
		Scopes:                 []string{"read:webhooks"},
	})
}

// givenDelivery is msg_1 sent to ep_1 at url (failed, then delivered) and to
// ep_2 (delivered), and msg_2 sent to ep_2 only.
func givenDelivery(t *testing.T, url string, msg1Payload map[string]any) *svixtest.Server {
	t.Helper()

	fake := svixtest.New(t, testAppID)
	fake.AddEndpoint(models.EndpointOut{Id: "ep_1", Url: url})
	fake.AddEndpoint(models.EndpointOut{Id: "ep_2", Url: "https://example.org/other"})
	fake.AddMessage(models.MessageOut{Id: "msg_1", EventId: new("evt_1"), EventType: "com.kaiten.instance.v1.created", Payload: msg1Payload, Timestamp: sentAt})
	fake.AddMessage(models.MessageOut{Id: "msg_2", EventType: "com.kaiten.license.v1.created", Payload: payload, Timestamp: sentAt.Add(time.Minute)})
	fake.AddDelivery("ep_1", svixtest.Delivery{MsgID: "msg_1", Status: models.MESSAGESTATUS_SUCCESS})
	fake.AddDelivery("ep_2", svixtest.Delivery{MsgID: "msg_1", Status: models.MESSAGESTATUS_SUCCESS})
	fake.AddDelivery("ep_2", svixtest.Delivery{MsgID: "msg_2", Status: models.MESSAGESTATUS_SUCCESS})
	fake.AddAttempt(models.MessageAttemptOut{
		Id: "atmpt_1", EndpointId: "ep_1", MsgId: "msg_1", Status: models.MESSAGESTATUS_FAIL,
		ResponseStatusCode: 503, Response: responseSecret, ResponseDurationMs: 5002, Timestamp: sentAt.Add(time.Second),
	})
	fake.AddAttempt(models.MessageAttemptOut{
		Id: "atmpt_2", EndpointId: "ep_1", MsgId: "msg_1", Status: models.MESSAGESTATUS_SUCCESS,
		ResponseStatusCode: 200, Response: "ok", ResponseDurationMs: 84, Timestamp: sentAt.Add(time.Hour),
		TriggerType: models.MESSAGEATTEMPTTRIGGERTYPE_MANUAL,
	})
	fake.AddAttempt(models.MessageAttemptOut{
		Id: "atmpt_other", EndpointId: "ep_2", MsgId: "msg_1", Status: models.MESSAGESTATUS_SUCCESS,
		ResponseStatusCode: 200, Timestamp: sentAt.Add(2 * time.Second),
	})
	return fake
}

func TestHandle_RejectsMissingPrincipal(t *testing.T) {
	t.Parallel()

	_, err := NewHandler(nil).Handle(context.Background(), "ep_1", "msg_1")

	require.Error(t, err)
	assert.True(t, kaitenerrors.IsUnauthorized(err))
	assert.Equal(t, "GetWebhookMessage.MissingPrincipal", kaitenerrors.GetCode(err))
}

// Both ids reach the Svix URL unescaped, so they are refused before the caller
// is checked and before any Svix call. A message's eventId is not its id.
func TestHandle_RejectsIDsThatAreNotIDs(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name, webhookID, messageID, code string
	}{
		{name: "a webhook id with a path", webhookID: "ep_1/secret", messageID: "msg_1", code: "GetWebhookMessage.InvalidWebhookID"},
		{name: "a webhook id with a query", webhookID: "ep_1?x=1", messageID: "msg_1", code: "GetWebhookMessage.InvalidWebhookID"},
		{name: "an empty webhook id", webhookID: "", messageID: "msg_1", code: "GetWebhookMessage.InvalidWebhookID"},
		{name: "an event id", webhookID: "ep_1", messageID: "0d6c6b8e-6a52-4e6e-9c63-2b5c4a0f9e11", code: "GetWebhookMessage.InvalidMessageID"},
		{name: "an endpoint id as message id", webhookID: "ep_1", messageID: "ep_1", code: "GetWebhookMessage.InvalidMessageID"},
		{name: "a message id with a query", webhookID: "ep_1", messageID: "msg_1?with_content=true", code: "GetWebhookMessage.InvalidMessageID"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			_, err := NewHandler(nil).Handle(context.Background(), tt.webhookID, tt.messageID)

			require.Error(t, err)
			assert.True(t, kaitenerrors.IsValidation(err))
			assert.Equal(t, tt.code, kaitenerrors.GetCode(err))
		})
	}
}

func TestHandle_ADeliveryCarriesItsEventAndThisEndpointsAttempts(t *testing.T) {
	t.Parallel()

	fake := givenDelivery(t, genericURL, payload)

	detail, err := NewHandler(fake.Client()).Handle(contextWithPrincipal(), "ep_1", "msg_1")

	require.NoError(t, err)
	assert.Equal(t, &schema.WebhookMessageDetail{
		MessageID:        "msg_1",
		EventID:          "evt_1",
		EventType:        "com.kaiten.instance.v1.created",
		Timestamp:        &sentAt,
		PayloadAvailable: true,
		Payload:          map[string]any{"name": "INSTANCE_CREATED", "type": "com.kaiten.instance.v1.created", "data": map[string]any{"customer": payloadSecret}},
		Attempts: []schema.WebhookAttempt{
			{ID: "atmpt_2", Timestamp: sentAt.Add(time.Hour), Status: schema.WebhookDeliveryStatusSuccess, ResponseStatusCode: 200, Response: "ok", ResponseDurationMs: 84, TriggerType: schema.WebhookTriggerManual},
			{ID: "atmpt_1", Timestamp: sentAt.Add(time.Second), Status: schema.WebhookDeliveryStatusFail, ResponseStatusCode: 503, Response: responseSecret, ResponseDurationMs: 5002, TriggerType: schema.WebhookTriggerScheduled},
		},
	}, detail)

	attemptsRequest := fake.Requests()[1]
	assert.Equal(t, "GET /attempt/msg/msg_1", attemptsRequest.String())
	assert.Equal(t, "ep_1", attemptsRequest.Query.Get("endpoint_id"), "only the asked endpoint's attempts")
}

func TestHandle_ChatServiceNamesAChatEndpoint(t *testing.T) {
	t.Parallel()

	tests := []struct{ url, want string }{
		{url: slackURL, want: "Slack"},
		{url: "https://chat.googleapis.com/v1/spaces/AAAA/messages?key=k&token=t", want: "Google Chat"},
		{url: genericURL, want: ""},
	}

	for _, tt := range tests {
		t.Run(tt.url, func(t *testing.T) {
			t.Parallel()

			detail, err := NewHandler(givenDelivery(t, tt.url, payload).Client()).Handle(contextWithPrincipal(), "ep_1", "msg_1")

			require.NoError(t, err)
			assert.Equal(t, tt.want, detail.ChatService)
		})
	}
}

// The outcome table of a delivery's detail: what Svix still has decides it.
func TestHandle_Outcomes(t *testing.T) {
	t.Parallel()

	t.Run("an expired payload is a 200 without it", func(t *testing.T) {
		t.Parallel()

		detail, err := NewHandler(givenDelivery(t, genericURL, map[string]any{"expired": true}).Client()).Handle(contextWithPrincipal(), "ep_1", "msg_1")

		require.NoError(t, err)
		assert.False(t, detail.PayloadAvailable)
		assert.Nil(t, detail.Payload)
		assert.Equal(t, "com.kaiten.instance.v1.created", detail.EventType, "the message is still there")
		assert.Len(t, detail.Attempts, 2)
	})

	t.Run("a message gone while its attempts remain is a 200 without it", func(t *testing.T) {
		t.Parallel()
		fake := givenDelivery(t, genericURL, payload)
		fake.Force("GET /msg/msg_1", http.StatusNotFound, "")

		detail, err := NewHandler(fake.Client()).Handle(contextWithPrincipal(), "ep_1", "msg_1")

		require.NoError(t, err)
		assert.False(t, detail.PayloadAvailable)
		assert.Nil(t, detail.Payload)
		assert.Empty(t, detail.EventType)
		assert.Nil(t, detail.Timestamp)
		assert.Len(t, detail.Attempts, 2)
	})

	t.Run("a message queued and not yet attempted has no attempt", func(t *testing.T) {
		t.Parallel()
		fake := givenDelivery(t, genericURL, payload)
		fake.AddMessage(models.MessageOut{Id: "msg_3", EventType: "com.kaiten.instance.v1.created", Payload: payload, Timestamp: sentAt.Add(time.Hour)})
		fake.AddDelivery("ep_1", svixtest.Delivery{MsgID: "msg_3", Status: models.MESSAGESTATUS_PENDING})

		detail, err := NewHandler(fake.Client()).Handle(contextWithPrincipal(), "ep_1", "msg_3")

		require.NoError(t, err)
		assert.True(t, detail.PayloadAvailable)
		assert.NotNil(t, detail.Attempts)
		assert.Empty(t, detail.Attempts)
	})

	notFound := []struct {
		name, webhookID, messageID, code string
		given                            func(*svixtest.Server)
	}{
		{name: "an unknown webhook", webhookID: "ep_unknown", messageID: "msg_1", code: "GetWebhookMessage.WebhookNotFound"},
		{name: "a message Svix has no trace of", webhookID: "ep_1", messageID: "msg_unknown", code: "GetWebhookMessage.MessageNotFound"},
		{name: "a message sent to another endpoint only", webhookID: "ep_1", messageID: "msg_2", code: "GetWebhookMessage.NotDelivered"},
		{
			// Published a moment ago: Svix has the message and has not yet
			// listed it for this endpoint. The console retries once.
			name: "a message just published, not yet listed for the endpoint", webhookID: "ep_1", messageID: "msg_3", code: "GetWebhookMessage.NotDelivered",
			given: func(fake *svixtest.Server) {
				fake.AddMessage(models.MessageOut{Id: "msg_3", EventType: "com.kaiten.instance.v1.created", Payload: payload, Timestamp: sentAt.Add(time.Hour)})
			},
		},
	}
	for _, tt := range notFound {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			fake := givenDelivery(t, genericURL, payload)
			if tt.given != nil {
				tt.given(fake)
			}

			_, err := NewHandler(fake.Client()).Handle(contextWithPrincipal(), tt.webhookID, tt.messageID)

			require.Error(t, err)
			assert.True(t, kaitenerrors.IsNotFound(err))
			assert.Equal(t, tt.code, kaitenerrors.GetCode(err))
		})
	}

	t.Run("a Svix failure is a 500 that withholds its cause", func(t *testing.T) {
		t.Parallel()
		fake := givenDelivery(t, genericURL, payload)
		fake.Force("GET /msg/msg_1", http.StatusInternalServerError, `{"code":"500","detail":"svix internals"}`)

		_, err := NewHandler(fake.Client()).Handle(contextWithPrincipal(), "ep_1", "msg_1")

		require.Error(t, err)
		assert.True(t, kaitenerrors.Is(err, kaitenerrors.KindInternal))
		assert.Equal(t, "GetWebhookMessage.LookupFailed", kaitenerrors.GetCode(err))
		assert.Equal(t, http.StatusInternalServerError, kaitenerrors.GetHTTPStatus(err))
	})

	// The shared Svix key over its rate, on any call of the lookup: a 503
	// worth retrying, not the caller's 429, with the Svix error as its cause.
	for _, request := range []string{"GET /endpoint/ep_1", "GET /attempt/msg/msg_1", "GET /msg/msg_1"} {
		t.Run("Svix over its rate: "+request, func(t *testing.T) {
			t.Parallel()
			fake := givenDelivery(t, genericURL, payload)
			fake.Force(request, http.StatusTooManyRequests, "")

			_, err := NewHandler(fake.Client()).Handle(contextWithPrincipal(), "ep_1", "msg_1")

			require.Error(t, err)
			assert.Equal(t, "GetWebhookMessage.Unavailable", kaitenerrors.GetCode(err))
			assert.Equal(t, http.StatusServiceUnavailable, kaitenerrors.GetHTTPStatus(err))
			assert.Equal(t, http.StatusTooManyRequests, svixhelper.Status(err))
		})
	}

	t.Run("Svix over its rate while listing the destinations", func(t *testing.T) {
		t.Parallel()
		fake := givenDelivery(t, genericURL, payload)
		fake.AddMessage(models.MessageOut{Id: "msg_3", EventType: "com.kaiten.instance.v1.created", Payload: payload, Timestamp: sentAt.Add(time.Hour)})
		fake.Force("GET /msg/msg_3/endpoint", http.StatusTooManyRequests, "")

		_, err := NewHandler(fake.Client()).Handle(contextWithPrincipal(), "ep_1", "msg_3")

		require.Error(t, err)
		assert.Equal(t, "GetWebhookMessage.Unavailable", kaitenerrors.GetCode(err))
		assert.Equal(t, http.StatusServiceUnavailable, kaitenerrors.GetHTTPStatus(err))
		assert.Equal(t, http.StatusTooManyRequests, svixhelper.Status(err))
	})
}

func serve(t *testing.T, fake *svixtest.Server) func(path string) (int, http.Header, string) {
	t.Helper()

	app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
	app.Use(func(c fiber.Ctx) error {
		c.SetContext(contextWithPrincipal())
		return c.Next()
	})
	RegisterEndpoint(app, NewHandler(fake.Client()))

	return func(path string) (int, http.Header, string) {
		resp, err := app.Test(httptest.NewRequest(http.MethodGet, path, nil))
		require.NoError(t, err)
		t.Cleanup(func() { _ = resp.Body.Close() })
		body, err := io.ReadAll(resp.Body)
		require.NoError(t, err)
		return resp.StatusCode, resp.Header, string(body)
	}
}

// Through the router, as the console reads it: never cached, empty lists as
// [], an absent payload as null, and the payload re-serialized -- keys sorted,
// a number beyond 2^53 rounded, HTML characters escaped. Equivalent JSON, not
// the bytes Svix signed, which is why the console must not offer it for a
// signature check.
func TestGetWebhookMessage_ThroughTheRouter(t *testing.T) {
	t.Parallel()

	t.Run("the payload is re-serialized and never cached", func(t *testing.T) {
		t.Parallel()
		fake := givenDelivery(t, genericURL, map[string]any{"zeta": 1, "alpha": "<b>&</b>", "big": int64(9007199254740993)})

		status, header, body := serve(t, fake)("/webhooks/ep_1/messages/msg_1")

		require.Equal(t, http.StatusOK, status, body)
		assert.Equal(t, "no-store", header.Get("Cache-Control"))
		assert.Contains(t, body, `"payload":{"alpha":"\u003cb\u003e\u0026\u003c/b\u003e","big":9007199254740992,"zeta":1}`)
		assert.Contains(t, body, `"payloadAvailable":true`)
	})

	t.Run("an expired payload is null and a queued message's attempts are []", func(t *testing.T) {
		t.Parallel()
		fake := givenDelivery(t, genericURL, payload)
		fake.AddMessage(models.MessageOut{Id: "msg_3", EventType: "com.kaiten.instance.v1.created", Payload: map[string]any{}, Timestamp: sentAt.Add(time.Hour)})
		fake.AddDelivery("ep_1", svixtest.Delivery{MsgID: "msg_3", Status: models.MESSAGESTATUS_PENDING})

		status, header, body := serve(t, fake)("/webhooks/ep_1/messages/msg_3")

		require.Equal(t, http.StatusOK, status, body)
		assert.Equal(t, "no-store", header.Get("Cache-Control"))
		assert.JSONEq(t, `{
			"messageId": "msg_3",
			"eventType": "com.kaiten.instance.v1.created",
			"timestamp": "2026-11-26T09:00:00Z",
			"payloadAvailable": false,
			"payload": null,
			"attempts": []
		}`, body)
	})

	t.Run("a chat endpoint's delivery names its service, and each attempt carries every field", func(t *testing.T) {
		t.Parallel()
		fake := givenDelivery(t, slackURL, payload)

		status, _, body := serve(t, fake)("/webhooks/ep_1/messages/msg_1")

		require.Equal(t, http.StatusOK, status, body)
		assert.JSONEq(t, `{
			"messageId": "msg_1",
			"eventId": "evt_1",
			"eventType": "com.kaiten.instance.v1.created",
			"timestamp": "2026-11-26T08:00:00Z",
			"payloadAvailable": true,
			"payload": {"name": "INSTANCE_CREATED", "type": "com.kaiten.instance.v1.created", "data": {"customer": "`+payloadSecret+`"}},
			"chatService": "Slack",
			"attempts": [
				{
					"id": "atmpt_2",
					"timestamp": "2026-11-26T09:00:00Z",
					"status": "success",
					"responseStatusCode": 200,
					"response": "ok",
					"responseDurationMs": 84,
					"triggerType": "manual"
				},
				{
					"id": "atmpt_1",
					"timestamp": "2026-11-26T08:00:01Z",
					"status": "fail",
					"responseStatusCode": 503,
					"response": "`+responseSecret+`",
					"responseDurationMs": 5002,
					"triggerType": "scheduled"
				}
			]
		}`, body)
	})

	t.Run("a Svix failure is a 500 with the route's code and none of what Svix said", func(t *testing.T) {
		t.Parallel()
		fake := givenDelivery(t, genericURL, payload)
		fake.Force("GET /msg/msg_1", http.StatusInternalServerError, `{"code":"500","detail":"svix internals"}`)

		status, _, body := serve(t, fake)("/webhooks/ep_1/messages/msg_1")

		assert.Equal(t, http.StatusInternalServerError, status)
		var problem struct {
			Code string `json:"code"`
		}
		require.NoError(t, json.Unmarshal([]byte(body), &problem), body)
		assert.Equal(t, "GetWebhookMessage.LookupFailed", problem.Code)
		assert.NotContains(t, body, "svix internals")
	})

	t.Run("an encoded id never reaches Svix", func(t *testing.T) {
		t.Parallel()
		fake := givenDelivery(t, genericURL, payload)
		get := serve(t, fake)

		status, _, _ := get("/webhooks/ep_1/messages/msg_1%3Fwith_content=false")
		assert.Equal(t, http.StatusBadRequest, status)
		status, _, _ = get("/webhooks/ep_1%2Fsecret/messages/msg_1")
		assert.Equal(t, http.StatusBadRequest, status)

		assert.Empty(t, fake.Requests())
	})
}

// recorder keeps every log record, with its attributes, as text.
type recorder struct {
	mu    sync.Mutex
	lines []string
}

func (r *recorder) Enabled(context.Context, slog.Level) bool { return true }

func (r *recorder) Handle(_ context.Context, record slog.Record) error {
	var line strings.Builder
	line.WriteString(record.Level.String() + " " + record.Message)
	record.Attrs(func(attr slog.Attr) bool {
		line.WriteString(" " + attr.String())
		return true
	})

	r.mu.Lock()
	defer r.mu.Unlock()
	r.lines = append(r.lines, line.String())
	return nil
}

func (r *recorder) WithAttrs([]slog.Attr) slog.Handler { return r }

func (r *recorder) WithGroup(string) slog.Handler { return r }

// The payload and the endpoint's responses are customer data: the read is
// logged by ids, never by content, whether it succeeds or fails.
//
// Not parallel: it swaps the process's default logger, which no other test of
// this package may log to meanwhile.
func TestHandle_LogsIDsNeverContent(t *testing.T) {
	logs := &recorder{}
	previous := slog.Default()
	slog.SetDefault(slog.New(logs))
	t.Cleanup(func() { slog.SetDefault(previous) })

	fake := givenDelivery(t, slackURL, payload)
	handler := NewHandler(fake.Client())

	_, err := handler.Handle(contextWithPrincipal(), "ep_1", "msg_1")
	require.NoError(t, err)

	fake.Force("GET /msg/msg_1", http.StatusInternalServerError, "")
	_, err = handler.Handle(contextWithPrincipal(), "ep_1", "msg_1")
	require.Error(t, err)

	logs.mu.Lock()
	defer logs.mu.Unlock()
	require.NotEmpty(t, logs.lines)

	var read string
	for _, line := range logs.lines {
		assert.NotContains(t, line, payloadSecret)
		assert.NotContains(t, line, responseSecret)
		assert.NotContains(t, line, "hooks.slack.com", "the endpoint URL is a bearer secret for a chat service")
		if strings.HasPrefix(line, "INFO webhook delivery read") {
			read = line
		}
	}
	require.NotEmpty(t, read, "a successful read is logged")
	for _, id := range []string{"subject=user_test", "appID=" + testAppID, "webhookID=ep_1", "messageID=msg_1"} {
		assert.Contains(t, read, id)
	}
}
