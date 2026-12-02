package subscriptions

import (
	"net/http"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	fiberapi "github.com/kaitencloud/kaiten/api/pkg/fiberapi"
	"github.com/stretchr/testify/assert"
	"github.com/svix/svix-webhooks/go/models"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/svix/svixtest"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
)

// A caller who may only read webhooks reads deliveries, payload included,
// and cannot resend one: the refusal comes before any Svix request.
func TestAReaderReadsDeliveriesAndCannotResendThem(t *testing.T) {
	t.Parallel()

	sentAt := time.Date(2026, time.November, 26, 8, 0, 0, 0, time.UTC)
	fake := svixtest.New(t, externalid.DeriveOrganizationID("org_acme").String())
	fake.AddEndpoint(models.EndpointOut{Id: "ep_1", Url: "https://example.com/hook", CreatedAt: sentAt, UpdatedAt: sentAt})
	fake.AddMessage(models.MessageOut{Id: "msg_1", EventType: "com.kaiten.instance.v1.created", Payload: map[string]any{"name": "INSTANCE_CREATED"}, Timestamp: sentAt})
	fake.AddDelivery("ep_1", svixtest.Delivery{MsgID: "msg_1", Status: models.MESSAGESTATUS_SUCCESS})
	fake.AddAttempt(models.MessageAttemptOut{Id: "atmpt_1", EndpointId: "ep_1", MsgId: "msg_1", Status: models.MESSAGESTATUS_SUCCESS, ResponseStatusCode: 200, Timestamp: sentAt.Add(time.Second)})

	server := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
	api := server.Group("/api")
	api.Use(func(c fiber.Ctx) error {
		c.SetContext(principal.ContextWithPrincipal(c.Context(), &principal.Principal{
			ExternalOrganizationID: "org_acme",
			Scopes:                 []string{"read:webhooks"},
		}))
		return c.Next()
	})
	NewUseCases(fake.Client(), &licence{entitled: true}).RegisterAPI(api)

	status, _ := call(t, server, http.MethodGet, "/api/webhooks/ep_1/messages")
	assert.Equal(t, http.StatusOK, status)

	status, _ = call(t, server, http.MethodGet, "/api/webhooks/ep_1/messages/msg_1")
	assert.Equal(t, http.StatusOK, status)

	read := len(fake.Requests())
	status, body := call(t, server, http.MethodPost, "/api/webhooks/ep_1/messages/msg_1/resend")
	assert.Equal(t, http.StatusForbidden, status)
	assert.Equal(t, "RequireScope.MissingScope", body.Code)
	assert.Len(t, fake.Requests(), read, "no Svix request for a refused resend")
}
