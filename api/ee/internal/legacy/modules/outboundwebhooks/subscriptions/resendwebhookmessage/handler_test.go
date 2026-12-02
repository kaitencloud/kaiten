package resendwebhookmessage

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

const resend = "POST /msg/msg_1/endpoint/ep_1/resend"

var (
	testAppID = externalid.DeriveOrganizationID("org_test").String()
	sentAt    = time.Date(2026, time.November, 26, 8, 0, 0, 0, time.UTC)
	payload   = map[string]any{"name": "INSTANCE_CREATED", "type": "com.kaiten.instance.v1.created"}
)

func contextWithScopes(scopes ...string) context.Context {
	return principal.ContextWithPrincipal(context.Background(), &principal.Principal{
		ExternalOrganizationID: "org_test",
		Subject:                "user_test",
		Scopes:                 scopes,
	})
}

// givenDelivery is msg_1, carrying msg1Payload, delivered to ep_1 and failed
// there, and msg_2 delivered to ep_2 only.
func givenDelivery(t *testing.T, msg1Payload map[string]any) *svixtest.Server {
	t.Helper()

	fake := svixtest.New(t, testAppID)
	fake.AddEndpoint(models.EndpointOut{Id: "ep_1", Url: "https://example.com/one"})
	fake.AddEndpoint(models.EndpointOut{Id: "ep_2", Url: "https://example.com/two"})
	fake.AddMessage(models.MessageOut{Id: "msg_1", EventType: "com.kaiten.instance.v1.created", Payload: msg1Payload, Timestamp: sentAt})
	fake.AddMessage(models.MessageOut{Id: "msg_2", EventType: "com.kaiten.instance.v1.created", Payload: payload, Timestamp: sentAt.Add(time.Minute)})
	fake.AddDelivery("ep_1", svixtest.Delivery{MsgID: "msg_1", Status: models.MESSAGESTATUS_FAIL})
	fake.AddDelivery("ep_2", svixtest.Delivery{MsgID: "msg_2", Status: models.MESSAGESTATUS_SUCCESS})
	fake.AddAttempt(models.MessageAttemptOut{Id: "atmpt_1", EndpointId: "ep_1", MsgId: "msg_1", Status: models.MESSAGESTATUS_FAIL, ResponseStatusCode: 503, Timestamp: sentAt.Add(time.Second)})
	fake.AddAttempt(models.MessageAttemptOut{Id: "atmpt_2", EndpointId: "ep_2", MsgId: "msg_2", Status: models.MESSAGESTATUS_SUCCESS, ResponseStatusCode: 200, Timestamp: sentAt.Add(time.Minute + time.Second)})
	return fake
}

func resends(fake *svixtest.Server) int {
	count := 0
	for _, request := range fake.Requests() {
		if request.Method == http.MethodPost {
			count++
		}
	}
	return count
}

func TestHandle_RejectsMissingPrincipal(t *testing.T) {
	t.Parallel()

	_, err := NewHandler(nil).Handle(context.Background(), "ep_1", "msg_1")

	require.Error(t, err)
	assert.True(t, kaitenerrors.IsUnauthorized(err))
	assert.Equal(t, "ResendWebhookMessage.MissingPrincipal", kaitenerrors.GetCode(err))
}

func TestHandle_RejectsIDsThatAreNotIDs(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name, webhookID, messageID, code string
	}{
		{name: "a webhook id with a path", webhookID: "ep_1/secret", messageID: "msg_1", code: "ResendWebhookMessage.InvalidWebhookID"},
		{name: "an event id", webhookID: "ep_1", messageID: "0d6c6b8e-6a52-4e6e-9c63-2b5c4a0f9e11", code: "ResendWebhookMessage.InvalidMessageID"},
		{name: "a message id with a path", webhookID: "ep_1", messageID: "msg_1/endpoint/ep_2", code: "ResendWebhookMessage.InvalidMessageID"},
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

func TestHandle_ResendsADeliveredMessageOnce(t *testing.T) {
	t.Parallel()

	fake := givenDelivery(t, payload)

	resent, err := NewHandler(fake.Client()).Handle(contextWithScopes("write:webhooks"), "ep_1", "msg_1")

	require.NoError(t, err)
	assert.Equal(t, &schema.ResendWebhookMessageResponse{MessageID: "msg_1", WebhookID: "ep_1"}, resent)
	lines := fake.RequestLines()
	assert.Equal(t, resend, lines[len(lines)-1], "the resend comes after the lookup")
	assert.Equal(t, 1, resends(fake))
}

// What is refused before any Svix write.
func TestHandle_RefusesWithoutWriting(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name       string
		webhookID  string
		messageID  string
		payload    map[string]any
		force      string
		wantStatus int
		wantCode   string
	}{
		{name: "a message sent to another endpoint only", webhookID: "ep_1", messageID: "msg_2", payload: payload, wantStatus: http.StatusNotFound, wantCode: "ResendWebhookMessage.NotDelivered"},
		{name: "a message Svix has no trace of", webhookID: "ep_1", messageID: "msg_unknown", payload: payload, wantStatus: http.StatusNotFound, wantCode: "ResendWebhookMessage.MessageNotFound"},
		{name: "an unknown webhook", webhookID: "ep_unknown", messageID: "msg_1", payload: payload, wantStatus: http.StatusNotFound, wantCode: "ResendWebhookMessage.WebhookNotFound"},
		{name: "an expired payload", webhookID: "ep_1", messageID: "msg_1", payload: map[string]any{"expired": true}, wantStatus: http.StatusConflict, wantCode: "ResendWebhookMessage.PayloadUnavailable"},
		{name: "an empty payload", webhookID: "ep_1", messageID: "msg_1", payload: map[string]any{}, wantStatus: http.StatusConflict, wantCode: "ResendWebhookMessage.PayloadUnavailable"},
		{name: "a message gone while its attempts remain", webhookID: "ep_1", messageID: "msg_1", payload: payload, force: "GET /msg/msg_1", wantStatus: http.StatusConflict, wantCode: "ResendWebhookMessage.PayloadUnavailable"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			fake := givenDelivery(t, tt.payload)
			if tt.force != "" {
				fake.Force(tt.force, http.StatusNotFound, "")
			}

			_, err := NewHandler(fake.Client()).Handle(contextWithScopes("write:webhooks"), tt.webhookID, tt.messageID)

			require.Error(t, err)
			assert.Equal(t, tt.wantStatus, kaitenerrors.GetHTTPStatus(err))
			assert.Equal(t, tt.wantCode, kaitenerrors.GetCode(err))
			assert.Zero(t, resends(fake), "no Svix write")
		})
	}
}

// A Svix server that ignores the attempts' endpoint_id filter answers with
// another endpoint's attempt at the message: that is no proof of a delivery
// here, so nothing is resent.
func TestHandle_AnotherEndpointsAttemptIsNoDeliveryHere(t *testing.T) {
	t.Parallel()

	fake := givenDelivery(t, payload)
	fake.IgnoreQuery("endpoint_id")

	_, err := NewHandler(fake.Client()).Handle(contextWithScopes("write:webhooks"), "ep_1", "msg_2")

	require.Error(t, err)
	assert.Equal(t, http.StatusNotFound, kaitenerrors.GetHTTPStatus(err))
	assert.Equal(t, "ResendWebhookMessage.NotDelivered", kaitenerrors.GetCode(err))
	assert.Zero(t, resends(fake), "no Svix write")
}

func TestHandle_ALookupFailureIsAFailedResend(t *testing.T) {
	t.Parallel()

	fake := givenDelivery(t, payload)
	fake.Force("GET /attempt/msg/msg_1", http.StatusInternalServerError, "")

	_, err := NewHandler(fake.Client()).Handle(contextWithScopes("write:webhooks"), "ep_1", "msg_1")

	require.Error(t, err)
	assert.True(t, kaitenerrors.Is(err, kaitenerrors.KindInternal))
	assert.Equal(t, "ResendWebhookMessage.ResendFailed", kaitenerrors.GetCode(err))
	assert.Zero(t, resends(fake))
}

// How Svix refusing the resend itself is answered. A 400, 409 or 422 is a
// refusal whose cause Svix's status does not tell, so the answer names none:
// never an expired payload, which the pre-check has just found available.
func TestHandle_SvixRefusingTheResend(t *testing.T) {
	t.Parallel()

	tests := []struct {
		status     int
		wantStatus int
		wantCode   string
	}{
		{status: http.StatusBadRequest, wantStatus: http.StatusConflict, wantCode: "ResendWebhookMessage.Refused"},
		{status: http.StatusConflict, wantStatus: http.StatusConflict, wantCode: "ResendWebhookMessage.Refused"},
		{status: http.StatusUnprocessableEntity, wantStatus: http.StatusConflict, wantCode: "ResendWebhookMessage.Refused"},
		{status: http.StatusNotFound, wantStatus: http.StatusNotFound, wantCode: "ResendWebhookMessage.NotDelivered"},
		{status: http.StatusTooManyRequests, wantStatus: http.StatusServiceUnavailable, wantCode: "ResendWebhookMessage.Unavailable"},
		{status: http.StatusInternalServerError, wantStatus: http.StatusInternalServerError, wantCode: "ResendWebhookMessage.ResendFailed"},
	}

	for _, tt := range tests {
		t.Run(fmt.Sprint(tt.status), func(t *testing.T) {
			t.Parallel()
			fake := givenDelivery(t, payload)
			// The body holds other statuses, as a URL holding the application
			// id may: only Svix's status decides.
			fake.Force(resend, tt.status, `{"code":"x","detail":"refused at /app/404/409/msg"}`)

			_, err := NewHandler(fake.Client()).Handle(contextWithScopes("write:webhooks"), "ep_1", "msg_1")

			require.Error(t, err)
			assert.Equal(t, tt.wantStatus, kaitenerrors.GetHTTPStatus(err))
			assert.Equal(t, tt.wantCode, kaitenerrors.GetCode(err))
			assert.Equal(t, 1, resends(fake), "one attempt, no retry of our own")
		})
	}
}

// Svix over its rate, on any call of the lookup or on the resend, is a 503
// worth retrying, not the caller's 429: the rate is the shared Svix key's. The
// Svix error stays the cause, for the log line.
func TestHandle_SvixOverItsRateIsUnavailable(t *testing.T) {
	t.Parallel()

	for _, request := range []string{"GET /endpoint/ep_1", "GET /attempt/msg/msg_1", "GET /msg/msg_1", resend} {
		t.Run(request, func(t *testing.T) {
			t.Parallel()
			fake := givenDelivery(t, payload)
			fake.Force(request, http.StatusTooManyRequests, "")

			_, err := NewHandler(fake.Client()).Handle(contextWithScopes("write:webhooks"), "ep_1", "msg_1")

			require.Error(t, err)
			assert.Equal(t, http.StatusServiceUnavailable, kaitenerrors.GetHTTPStatus(err))
			assert.Equal(t, "ResendWebhookMessage.Unavailable", kaitenerrors.GetCode(err))
			assert.Equal(t, http.StatusTooManyRequests, svixhelper.Status(err), "the Svix error is the cause")
			if request != resend {
				assert.Zero(t, resends(fake), "no Svix write after a failed lookup")
			}
		})
	}
}

// Svix answering 202 with a body that is not JSON accepted the resend: the
// SDK's decode error must not read as a failure, or the user resends twice.
func TestHandle_AnAcceptedResendWithAnUndecodableBodyIsAccepted(t *testing.T) {
	t.Parallel()

	fake := givenDelivery(t, payload)
	fake.Force(resend, http.StatusAccepted, " ")

	resent, err := NewHandler(fake.Client()).Handle(contextWithScopes("write:webhooks"), "ep_1", "msg_1")

	require.NoError(t, err)
	assert.Equal(t, "msg_1", resent.MessageID)
}

// Through the router: 202 with the ids for a writer, and 403 with no Svix
// request at all for a caller who may only read.
func TestResendWebhookMessage_ThroughTheRouter(t *testing.T) {
	t.Parallel()

	serve := func(t *testing.T, fake *svixtest.Server, scopes ...string) (int, string) {
		t.Helper()

		app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
		app.Use(func(c fiber.Ctx) error {
			c.SetContext(contextWithScopes(scopes...))
			return c.Next()
		})
		RegisterEndpoint(app, NewHandler(fake.Client()))

		resp, err := app.Test(httptest.NewRequest(http.MethodPost, "/webhooks/ep_1/messages/msg_1/resend", nil))
		require.NoError(t, err)
		t.Cleanup(func() { _ = resp.Body.Close() })
		body, err := io.ReadAll(resp.Body)
		require.NoError(t, err)
		return resp.StatusCode, string(body)
	}

	t.Run("a writer", func(t *testing.T) {
		t.Parallel()
		fake := givenDelivery(t, payload)

		status, body := serve(t, fake, "write:webhooks")

		assert.Equal(t, http.StatusAccepted, status)
		assert.JSONEq(t, `{"messageId":"msg_1","webhookId":"ep_1"}`, body)
		assert.Equal(t, 1, resends(fake))
	})

	// The lookup failing and the resend itself failing: a 500 with the
	// route's code and none of what Svix said.
	for _, request := range []string{"GET /attempt/msg/msg_1", resend} {
		t.Run("a Svix failure: "+request, func(t *testing.T) {
			t.Parallel()
			fake := givenDelivery(t, payload)
			fake.Force(request, http.StatusInternalServerError, `{"code":"500","detail":"svix internals"}`)

			status, body := serve(t, fake, "write:webhooks")

			assert.Equal(t, http.StatusInternalServerError, status)
			var problem struct {
				Code string `json:"code"`
			}
			require.NoError(t, json.Unmarshal([]byte(body), &problem), body)
			assert.Equal(t, "ResendWebhookMessage.ResendFailed", problem.Code)
			assert.NotContains(t, body, "svix internals")
		})
	}

	// Svix refusing the resend: a 409 whose detail names no cause, and none of
	// what Svix said.
	for _, svixStatus := range []int{http.StatusBadRequest, http.StatusConflict, http.StatusUnprocessableEntity} {
		t.Run(fmt.Sprint("Svix refusing the resend: ", svixStatus), func(t *testing.T) {
			t.Parallel()
			fake := givenDelivery(t, payload)
			fake.Force(resend, svixStatus, `{"code":"x","detail":"svix internals"}`)

			status, body := serve(t, fake, "write:webhooks")

			assert.Equal(t, http.StatusConflict, status)
			var problem struct {
				Code   string `json:"code"`
				Detail string `json:"detail"`
			}
			require.NoError(t, json.Unmarshal([]byte(body), &problem), body)
			assert.Equal(t, "ResendWebhookMessage.Refused", problem.Code)
			assert.Equal(t, "the webhook service refused to resend this delivery", problem.Detail)
			assert.NotContains(t, body, "svix internals")
			assert.Equal(t, 1, resends(fake))
		})
	}

	t.Run("Svix over its rate", func(t *testing.T) {
		t.Parallel()
		fake := givenDelivery(t, payload)
		fake.Force(resend, http.StatusTooManyRequests, `{"code":"429","detail":"svix internals"}`)

		status, body := serve(t, fake, "write:webhooks")

		assert.Equal(t, http.StatusServiceUnavailable, status)
		var problem struct {
			Code   string `json:"code"`
			Detail string `json:"detail"`
		}
		require.NoError(t, json.Unmarshal([]byte(body), &problem), body)
		assert.Equal(t, "ResendWebhookMessage.Unavailable", problem.Code)
		assert.Equal(t, "the webhook service is busy; try again shortly", problem.Detail)
		assert.NotContains(t, body, "svix internals")
	})

	t.Run("a reader", func(t *testing.T) {
		t.Parallel()
		fake := givenDelivery(t, payload)

		status, body := serve(t, fake, "read:webhooks")

		assert.Equal(t, http.StatusForbidden, status)
		assert.Contains(t, body, "RequireScope.MissingScope")
		assert.Empty(t, fake.Requests())
	})
}
