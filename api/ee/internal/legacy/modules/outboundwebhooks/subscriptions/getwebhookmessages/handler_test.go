package getwebhookmessages

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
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

var testAppID = externalid.DeriveOrganizationID("org_test").String()

func contextWithPrincipal() context.Context {
	return principal.ContextWithPrincipal(context.Background(), &principal.Principal{
		ExternalOrganizationID: "org_test",
		Scopes:                 []string{"read:webhooks"},
	})
}

// givenEndpoint is a fake Svix holding ep_1 and no delivery yet.
func givenEndpoint(t *testing.T) *svixtest.Server {
	t.Helper()

	fake := svixtest.New(t, testAppID)
	fake.AddEndpoint(models.EndpointOut{
		Id: "ep_1", Url: "https://example.com/hooks/kaiten",
		CreatedAt: time.Date(2026, time.November, 2, 9, 14, 3, 0, time.UTC),
		UpdatedAt: time.Date(2026, time.November, 20, 16, 1, 44, 0, time.UTC),
	})
	return fake
}

// send adds a message delivered to ep_1 with status, created at, and one
// attempt per entry of attempts (each a status), a second apart after it.
func send(fake *svixtest.Server, id string, at time.Time, status models.MessageStatus, nextAttempt *time.Time, attempts ...models.MessageStatus) {
	fake.AddMessage(models.MessageOut{Id: id, EventType: "com.kaiten.instance.v1.created", Payload: map[string]any{"name": "INSTANCE_CREATED"}, Timestamp: at})
	fake.AddDelivery("ep_1", svixtest.Delivery{MsgID: id, Status: status, NextAttempt: nextAttempt})
	for i, attemptStatus := range attempts {
		code := int16(200)
		if attemptStatus == models.MESSAGESTATUS_FAIL {
			code = 503
		}
		fake.AddAttempt(models.MessageAttemptOut{
			Id: fmt.Sprintf("atmpt_%s_%d", id, i), EndpointId: "ep_1", MsgId: id, Status: attemptStatus,
			ResponseStatusCode: code, Response: "endpoint answer", ResponseDurationMs: 84, Timestamp: at.Add(time.Duration(i+1) * time.Second),
		})
	}
}

func list(t *testing.T, fake *svixtest.Server, query Query) *schema.WebhookMessagesResponse {
	t.Helper()

	response, err := NewHandler(fake.Client()).Handle(contextWithPrincipal(), "ep_1", query)
	require.NoError(t, err)
	return response
}

func requestsTo(fake *svixtest.Server, line string) []svixtest.Request {
	var matching []svixtest.Request
	for _, request := range fake.Requests() {
		if request.String() == line {
			matching = append(matching, request)
		}
	}
	return matching
}

func TestHandle_RejectsMissingPrincipal(t *testing.T) {
	t.Parallel()

	_, err := NewHandler(nil).Handle(context.Background(), "ep_1", Query{})

	require.Error(t, err)
	assert.True(t, kaitenerrors.IsUnauthorized(err))
	assert.Equal(t, "GetWebhookMessages.MissingPrincipal", kaitenerrors.GetCode(err))
}

// The id and the query are checked before the caller and before any Svix call.
func TestHandle_RejectsAnInvalidRequest(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name      string
		webhookID string
		query     Query
		code      string
	}{
		{name: "an id with a path", webhookID: "ep_1/secret", code: "GetWebhookMessages.InvalidWebhookID"},
		{name: "an empty id", webhookID: "", code: "GetWebhookMessages.InvalidWebhookID"},
		{name: "limit 0", webhookID: "ep_1", query: Query{Limit: "0"}, code: "GetWebhookMessages.InvalidLimit"},
		{name: "limit 101", webhookID: "ep_1", query: Query{Limit: "101"}, code: "GetWebhookMessages.InvalidLimit"},
		{name: "limit not a number", webhookID: "ep_1", query: Query{Limit: "abc"}, code: "GetWebhookMessages.InvalidLimit"},
		{name: "a negative limit", webhookID: "ep_1", query: Query{Limit: "-1"}, code: "GetWebhookMessages.InvalidLimit"},
		{name: "a fractional limit", webhookID: "ep_1", query: Query{Limit: "1.5"}, code: "GetWebhookMessages.InvalidLimit"},
		{name: "withAttempts yes", webhookID: "ep_1", query: Query{WithAttempts: "yes"}, code: "GetWebhookMessages.InvalidWithAttempts"},
		{name: "withAttempts 1", webhookID: "ep_1", query: Query{WithAttempts: "1"}, code: "GetWebhookMessages.InvalidWithAttempts"},
		{name: "withAttempts TRUE", webhookID: "ep_1", query: Query{WithAttempts: "TRUE"}, code: "GetWebhookMessages.InvalidWithAttempts"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			_, err := NewHandler(nil).Handle(context.Background(), tt.webhookID, tt.query)

			require.Error(t, err)
			assert.True(t, kaitenerrors.IsValidation(err))
			assert.Equal(t, tt.code, kaitenerrors.GetCode(err))
		})
	}
}

func TestHandle_AnUnknownWebhookIsNotFound(t *testing.T) {
	t.Parallel()

	fake := givenEndpoint(t)

	_, err := NewHandler(fake.Client()).Handle(contextWithPrincipal(), "ep_unknown", Query{})

	require.Error(t, err)
	assert.True(t, kaitenerrors.IsNotFound(err))
	assert.Equal(t, "GetWebhookMessages.WebhookNotFound", kaitenerrors.GetCode(err))
	assert.Equal(t, []string{"GET /endpoint/ep_unknown"}, fake.RequestLines())
}

func TestHandle_OneEntryPerMessage(t *testing.T) {
	t.Parallel()

	fake := givenEndpoint(t)
	t0 := time.Date(2026, time.November, 26, 8, 0, 0, 0, time.UTC)
	retryAt := t0.Add(time.Hour)
	send(fake, "msg_1", t0, models.MESSAGESTATUS_SUCCESS, nil, models.MESSAGESTATUS_FAIL, models.MESSAGESTATUS_FAIL, models.MESSAGESTATUS_SUCCESS)
	send(fake, "msg_2", t0.Add(time.Minute), models.MESSAGESTATUS_PENDING, &retryAt, models.MESSAGESTATUS_FAIL)
	send(fake, "msg_3", t0.Add(2*time.Minute), models.MESSAGESTATUS_PENDING, nil)
	send(fake, "msg_4", t0.Add(3*time.Minute), models.MESSAGESTATUS_FAIL, nil, models.MESSAGESTATUS_FAIL)
	fake.AddMessage(models.MessageOut{Id: "msg_5", EventType: "com.example.unknown.v9.happened", Timestamp: t0.Add(4 * time.Minute)})
	fake.AddDelivery("ep_1", svixtest.Delivery{MsgID: "msg_5", Status: models.MESSAGESTATUS_SENDING})

	response := list(t, fake, Query{})

	assert.Equal(t, schema.WebhookRef{
		ID: "ep_1", URL: "https://example.com/hooks/kaiten",
		CreatedAt: time.Date(2026, time.November, 2, 9, 14, 3, 0, time.UTC),
		UpdatedAt: time.Date(2026, time.November, 20, 16, 1, 44, 0, time.UTC),
	}, response.Webhook)
	require.Len(t, response.Messages, 5)

	byID := make(map[string]schema.WebhookMessage)
	for _, message := range response.Messages {
		byID[message.MessageID] = message
	}
	assert.Equal(t, "msg_5", response.Messages[0].MessageID, "newest first")
	assert.Equal(t, "com.example.unknown.v9.happened", byID["msg_5"].EventType, "an event type no catalogue knows passes through")

	delivered := byID["msg_1"]
	assert.Equal(t, schema.WebhookDeliveryStatusSuccess, delivered.Status)
	require.NotNil(t, delivered.AttemptCount)
	assert.Equal(t, 3, *delivered.AttemptCount)
	require.NotNil(t, delivered.LastAttempt)
	assert.Equal(t, "atmpt_msg_1_2", delivered.LastAttempt.ID, "the newest attempt")
	assert.Equal(t, 200, delivered.LastAttempt.ResponseStatusCode)
	assert.Equal(t, int64(84), delivered.LastAttempt.ResponseDurationMs)
	assert.Empty(t, delivered.LastAttempt.Response, "no response text in a list")

	retrying := byID["msg_2"]
	assert.Equal(t, schema.WebhookDeliveryStatusPending, retrying.Status, "failed once, retry scheduled: still pending")
	require.NotNil(t, retrying.NextAttempt)
	assert.Equal(t, retryAt, *retrying.NextAttempt)
	assert.Equal(t, schema.WebhookDeliveryStatusFail, retrying.LastAttempt.Status)

	queued := byID["msg_3"]
	require.NotNil(t, queued.AttemptCount)
	assert.Equal(t, 0, *queued.AttemptCount)
	assert.Nil(t, queued.LastAttempt)
	assert.Nil(t, queued.NextAttempt)

	assert.Equal(t, schema.WebhookMessagesSummary{Total: 5, Delivered: 1, Failed: 1, Pending: 3}, response.Summary)
	assert.False(t, response.HasMore)

	messagePage := requestsTo(fake, "GET /endpoint/ep_1/msg")
	require.Len(t, messagePage, 1)
	assert.Equal(t, "50", messagePage[0].Query.Get("limit"), "50 by default")
	assert.Equal(t, "false", messagePage[0].Query.Get("with_content"), "payloads never travel")
	for _, request := range fake.Requests() {
		assert.False(t, request.Query.Has("before") || request.Query.Has("after"), "Svix's 90-day window applies: %s", request)
		assert.False(t, request.Query.Has("with_msg"), "the messages are already known: %s", request)
	}
}

func TestHandle_WithoutAttemptsMakesNoAttemptRequest(t *testing.T) {
	t.Parallel()

	fake := givenEndpoint(t)
	t0 := time.Date(2026, time.November, 26, 8, 0, 0, 0, time.UTC)
	for i := range 25 {
		send(fake, fmt.Sprintf("msg_%02d", i), t0.Add(time.Duration(i)*time.Minute), models.MESSAGESTATUS_SUCCESS, nil, models.MESSAGESTATUS_SUCCESS)
	}

	response := list(t, fake, Query{Limit: "20", WithAttempts: "false"})

	assert.Equal(t, []string{"GET /endpoint/ep_1", "GET /endpoint/ep_1/msg"}, fake.RequestLines())
	assert.Equal(t, "20", fake.Requests()[1].Query.Get("limit"))
	require.Len(t, response.Messages, 20)
	for _, message := range response.Messages {
		assert.Nil(t, message.AttemptCount)
		assert.Nil(t, message.LastAttempt)
	}
	assert.True(t, response.HasMore)
	assert.Equal(t, schema.WebhookMessagesSummary{Total: 20, Delivered: 20}, response.Summary)
}

func TestHandle_JoinsAttemptsAcrossSvixPages(t *testing.T) {
	t.Parallel()

	fake := givenEndpoint(t)
	t0 := time.Date(2026, time.November, 26, 8, 0, 0, 0, time.UTC)
	for i := range 60 {
		send(fake, fmt.Sprintf("msg_%02d", i), t0.Add(time.Duration(i)*time.Minute), models.MESSAGESTATUS_SUCCESS, nil, models.MESSAGESTATUS_FAIL, models.MESSAGESTATUS_SUCCESS)
	}

	response := list(t, fake, Query{Limit: "100"})

	require.Len(t, response.Messages, 60)
	for _, message := range response.Messages {
		require.NotNil(t, message.AttemptCount, message.MessageID)
		assert.Equal(t, 2, *message.AttemptCount, message.MessageID)
		assert.Equal(t, "atmpt_"+message.MessageID+"_1", message.LastAttempt.ID)
	}
	pages := requestsTo(fake, "GET /attempt/endpoint/ep_1")
	require.Len(t, pages, 2, "120 attempts, 100 a page")
	assert.Equal(t, "100", pages[0].Query.Get("limit"))
	assert.NotEmpty(t, pages[1].Query.Get("iterator"))
}

// The attempts are read only as far back as the oldest message listed.
func TestHandle_StopsReadingAttemptsPastTheOldestMessage(t *testing.T) {
	t.Parallel()

	fake := givenEndpoint(t)
	t0 := time.Date(2026, time.November, 26, 8, 0, 0, 0, time.UTC)
	for i := range 150 {
		send(fake, fmt.Sprintf("msg_%03d", i), t0.Add(time.Duration(i)*time.Minute), models.MESSAGESTATUS_SUCCESS, nil, models.MESSAGESTATUS_SUCCESS)
	}

	response := list(t, fake, Query{Limit: "10"})

	assert.Len(t, requestsTo(fake, "GET /attempt/endpoint/ep_1"), 1)
	require.Len(t, response.Messages, 10)
	for _, message := range response.Messages {
		require.NotNil(t, message.AttemptCount, message.MessageID)
		assert.Equal(t, 1, *message.AttemptCount)
	}
	assert.True(t, response.HasMore)
}

// Five pages at most: past them, a message whose attempts were not all read
// has no count rather than a wrong one.
func TestHandle_ReadsFiveAttemptPagesAtMost(t *testing.T) {
	t.Parallel()

	fake := givenEndpoint(t)
	t0 := time.Date(2026, time.November, 26, 8, 0, 0, 0, time.UTC)
	busy := make([]models.MessageStatus, 600)
	for i := range busy {
		busy[i] = models.MESSAGESTATUS_FAIL
	}
	send(fake, "msg_old", t0, models.MESSAGESTATUS_SUCCESS, nil, models.MESSAGESTATUS_SUCCESS)
	send(fake, "msg_busy", t0.Add(time.Minute), models.MESSAGESTATUS_FAIL, nil, busy...)
	// Created after the 500th newest attempt: all its attempts are read.
	send(fake, "msg_new", t0.Add(time.Minute+590*time.Second), models.MESSAGESTATUS_SUCCESS, nil, models.MESSAGESTATUS_SUCCESS)

	response := list(t, fake, Query{})

	assert.Len(t, requestsTo(fake, "GET /attempt/endpoint/ep_1"), 5)
	require.Len(t, response.Messages, 3)
	assert.Equal(t, "msg_new", response.Messages[0].MessageID)
	require.NotNil(t, response.Messages[0].AttemptCount)
	assert.Equal(t, 1, *response.Messages[0].AttemptCount)
	for _, message := range response.Messages[1:] {
		assert.Nil(t, message.AttemptCount, message.MessageID)
		assert.Nil(t, message.LastAttempt, message.MessageID)
		assert.NotEmpty(t, message.Status, "the status is still known")
	}
}

// A Svix 404 is the webhook gone, a 429 the shared Svix key over its rate (a
// 503 worth retrying, the Svix error kept as its cause), and every other
// failure a 500 that withholds its cause.
func TestHandle_SvixFailures(t *testing.T) {
	t.Parallel()

	tests := []struct {
		request    string
		status     int
		wantStatus int
		code       string
	}{
		{request: "GET /endpoint/ep_1", status: http.StatusInternalServerError, wantStatus: http.StatusInternalServerError, code: "GetWebhookMessages.LookupFailed"},
		{request: "GET /endpoint/ep_1/msg", status: http.StatusInternalServerError, wantStatus: http.StatusInternalServerError, code: "GetWebhookMessages.LookupFailed"},
		{request: "GET /attempt/endpoint/ep_1", status: http.StatusBadGateway, wantStatus: http.StatusInternalServerError, code: "GetWebhookMessages.LookupFailed"},
		{request: "GET /endpoint/ep_1/msg", status: http.StatusNotFound, wantStatus: http.StatusNotFound, code: "GetWebhookMessages.WebhookNotFound"},
		{request: "GET /endpoint/ep_1", status: http.StatusTooManyRequests, wantStatus: http.StatusServiceUnavailable, code: "GetWebhookMessages.Unavailable"},
		{request: "GET /endpoint/ep_1/msg", status: http.StatusTooManyRequests, wantStatus: http.StatusServiceUnavailable, code: "GetWebhookMessages.Unavailable"},
		{request: "GET /attempt/endpoint/ep_1", status: http.StatusTooManyRequests, wantStatus: http.StatusServiceUnavailable, code: "GetWebhookMessages.Unavailable"},
	}

	for _, tt := range tests {
		t.Run(fmt.Sprintf("%s %d", tt.request, tt.status), func(t *testing.T) {
			t.Parallel()
			fake := givenEndpoint(t)
			send(fake, "msg_1", time.Date(2026, time.November, 26, 8, 0, 0, 0, time.UTC), models.MESSAGESTATUS_SUCCESS, nil, models.MESSAGESTATUS_SUCCESS)
			fake.Force(tt.request, tt.status, `{"code":"x","detail":"svix internals at /app/404"}`)

			_, err := NewHandler(fake.Client()).Handle(contextWithPrincipal(), "ep_1", Query{})

			require.Error(t, err)
			assert.Equal(t, tt.code, kaitenerrors.GetCode(err))
			assert.Equal(t, tt.wantStatus, kaitenerrors.GetHTTPStatus(err))
			if tt.status == http.StatusTooManyRequests {
				assert.Equal(t, http.StatusTooManyRequests, svixhelper.Status(err), "the Svix error is the cause")
			}
		})
	}
}

// Through the router, as the console reads the raw body: a webhook with no
// delivery answers [] and a zero summary, never null, and nothing is cached.
func TestGetWebhookMessages_ThroughTheRouter(t *testing.T) {
	t.Parallel()

	fake := givenEndpoint(t)
	app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
	app.Use(func(c fiber.Ctx) error {
		c.SetContext(contextWithPrincipal())
		return c.Next()
	})
	RegisterEndpoint(app, NewHandler(fake.Client()))

	get := func(path string) (int, http.Header, string) {
		resp, err := app.Test(httptest.NewRequest(http.MethodGet, path, nil))
		require.NoError(t, err)
		t.Cleanup(func() { _ = resp.Body.Close() })
		body, err := io.ReadAll(resp.Body)
		require.NoError(t, err)
		return resp.StatusCode, resp.Header, string(body)
	}

	status, header, body := get("/webhooks/ep_1/messages")
	require.Equal(t, http.StatusOK, status, body)
	assert.Equal(t, "no-store", header.Get("Cache-Control"))
	assert.JSONEq(t, `{
		"webhook": {"id": "ep_1", "url": "https://example.com/hooks/kaiten", "createdAt": "2026-11-02T09:14:03Z", "updatedAt": "2026-11-20T16:01:44Z"},
		"messages": [],
		"summary": {"total": 0, "delivered": 0, "failed": 0, "pending": 0},
		"hasMore": false
	}`, body)

	status, _, _ = get("/webhooks/ep_1/messages?limit=abc")
	assert.Equal(t, http.StatusBadRequest, status)
	status, _, _ = get("/webhooks/ep_1/messages?withAttempts=maybe")
	assert.Equal(t, http.StatusBadRequest, status)

	status, _, _ = get("/webhooks/ep_1/messages?limit=20&withAttempts=false")
	assert.Equal(t, http.StatusOK, status)
	assert.Equal(t, "20", requestsTo(fake, "GET /endpoint/ep_1/msg")[1].Query.Get("limit"))
}

func serve(t *testing.T, fake *svixtest.Server) func(path string) (int, string) {
	t.Helper()

	app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
	app.Use(func(c fiber.Ctx) error {
		c.SetContext(contextWithPrincipal())
		return c.Next()
	})
	RegisterEndpoint(app, NewHandler(fake.Client()))

	return func(path string) (int, string) {
		resp, err := app.Test(httptest.NewRequest(http.MethodGet, path, nil))
		require.NoError(t, err)
		t.Cleanup(func() { _ = resp.Body.Close() })
		body, err := io.ReadAll(resp.Body)
		require.NoError(t, err)
		return resp.StatusCode, string(body)
	}
}

// The wire names and optionality of a list entry and its last attempt, as the
// console's hand-written types read them: a retrying entry with nextAttempt, a
// count and its last attempt without the response text; a queued entry whose
// attemptCount is 0, present, with neither lastAttempt nor nextAttempt; and,
// without attempts, entries with no attemptCount key at all.
func TestGetWebhookMessages_ThroughTheRouter_WireShape(t *testing.T) {
	t.Parallel()

	fake := givenEndpoint(t)
	t0 := time.Date(2026, time.November, 26, 8, 0, 0, 0, time.UTC)
	retryAt := t0.Add(time.Hour)
	fake.AddMessage(models.MessageOut{Id: "msg_retrying", EventId: new("evt_1"), EventType: "com.kaiten.instance.v1.created", Payload: map[string]any{"name": "INSTANCE_CREATED"}, Timestamp: t0})
	fake.AddDelivery("ep_1", svixtest.Delivery{MsgID: "msg_retrying", Status: models.MESSAGESTATUS_PENDING, NextAttempt: &retryAt})
	for i := range 3 {
		fake.AddAttempt(models.MessageAttemptOut{
			Id: fmt.Sprintf("atmpt_%d", i), EndpointId: "ep_1", MsgId: "msg_retrying", Status: models.MESSAGESTATUS_FAIL,
			ResponseStatusCode: 503, Response: "endpoint answer", ResponseDurationMs: 84, Timestamp: t0.Add(time.Duration(i+1) * time.Second),
		})
	}
	send(fake, "msg_queued", t0.Add(time.Minute), models.MESSAGESTATUS_PENDING, nil)
	get := serve(t, fake)

	status, body := get("/webhooks/ep_1/messages")

	require.Equal(t, http.StatusOK, status, body)
	assert.JSONEq(t, `{
		"webhook": {"id": "ep_1", "url": "https://example.com/hooks/kaiten", "createdAt": "2026-11-02T09:14:03Z", "updatedAt": "2026-11-20T16:01:44Z"},
		"messages": [
			{
				"messageId": "msg_queued",
				"eventType": "com.kaiten.instance.v1.created",
				"timestamp": "2026-11-26T08:01:00Z",
				"status": "pending",
				"attemptCount": 0
			},
			{
				"messageId": "msg_retrying",
				"eventId": "evt_1",
				"eventType": "com.kaiten.instance.v1.created",
				"timestamp": "2026-11-26T08:00:00Z",
				"status": "pending",
				"nextAttempt": "2026-11-26T09:00:00Z",
				"attemptCount": 3,
				"lastAttempt": {
					"id": "atmpt_2",
					"timestamp": "2026-11-26T08:00:03Z",
					"status": "fail",
					"responseStatusCode": 503,
					"responseDurationMs": 84,
					"triggerType": "scheduled"
				}
			}
		],
		"summary": {"total": 2, "delivered": 0, "failed": 0, "pending": 2},
		"hasMore": false
	}`, body)

	status, body = get("/webhooks/ep_1/messages?withAttempts=false")

	require.Equal(t, http.StatusOK, status, body)
	assert.JSONEq(t, `{
		"webhook": {"id": "ep_1", "url": "https://example.com/hooks/kaiten", "createdAt": "2026-11-02T09:14:03Z", "updatedAt": "2026-11-20T16:01:44Z"},
		"messages": [
			{
				"messageId": "msg_queued",
				"eventType": "com.kaiten.instance.v1.created",
				"timestamp": "2026-11-26T08:01:00Z",
				"status": "pending"
			},
			{
				"messageId": "msg_retrying",
				"eventId": "evt_1",
				"eventType": "com.kaiten.instance.v1.created",
				"timestamp": "2026-11-26T08:00:00Z",
				"status": "pending",
				"nextAttempt": "2026-11-26T09:00:00Z"
			}
		],
		"summary": {"total": 2, "delivered": 0, "failed": 0, "pending": 2},
		"hasMore": false
	}`, body)
}

// A Svix failure reaches the caller as a 500 with the route's code, and none
// of what Svix said.
func TestGetWebhookMessages_ThroughTheRouter_ASvixFailureWithholdsItsCause(t *testing.T) {
	t.Parallel()

	fake := givenEndpoint(t)
	fake.Force("GET /endpoint/ep_1/msg", http.StatusInternalServerError, `{"code":"x","detail":"svix internals at /app/404"}`)

	status, body := serve(t, fake)("/webhooks/ep_1/messages")

	assert.Equal(t, http.StatusInternalServerError, status)
	var problem struct {
		Code string `json:"code"`
	}
	require.NoError(t, json.Unmarshal([]byte(body), &problem), body)
	assert.Equal(t, "GetWebhookMessages.LookupFailed", problem.Code)
	assert.NotContains(t, body, "svix internals")
}
