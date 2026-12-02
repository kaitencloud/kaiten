package subscriptions

import (
	"context"
	"io"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/fiberapi"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
)

type messagesReaderFunc func(context.Context, uuid.UUID, string, MessageListQuery) (BoundMessagePage, error)

func (f messagesReaderFunc) ReadEndpointMessages(ctx context.Context, org uuid.UUID, endpoint string, query MessageListQuery) (BoundMessagePage, error) {
	return f(ctx, org, endpoint, query)
}

func TestEndpointMessagesProjectionAndScope(t *testing.T) {
	for _, tc := range []struct {
		name, query, wire string
		opts              MessageListQuery
		edit              func(*BoundMessagePage)
		readErr           error
		status, calls     int
		stripCounts       bool
	}{
		{name: "legacy defaults and message-level status summary", opts: MessageListQuery{50, true}, status: 200, calls: 1,
			wire: `"summary":{"total":3,"delivered":1,"failed":0,"pending":2},"hasMore":true`},
		{name: "omit attempt data unless requested", query: "?limit=3&withAttempts=false", opts: MessageListQuery{3, false}, status: 200, calls: 1, stripCounts: true},
		{name: "empty page", opts: MessageListQuery{50, true}, status: 200, calls: 1, wire: `"messages":[]`,
			edit: func(p *BoundMessagePage) { p.Messages = nil }},
		{name: "invalid pagination limit", query: "?limit=101", status: 400, wire: "InvalidLimit"},
		{name: "invalid attempt toggle", query: "?withAttempts=True", status: 400, wire: "InvalidWithAttempts"},
		{name: "wrong tenant", opts: MessageListQuery{50, true}, status: 500, calls: 1, edit: func(p *BoundMessagePage) { p.Organization = uuid.New() }},
		{name: "wrong endpoint", opts: MessageListQuery{50, true}, status: 500, calls: 1, edit: func(p *BoundMessagePage) { p.Messages[0].EndpointID = "ep_other" }},
		{name: "wrong endpoint attempt", opts: MessageListQuery{50, true}, status: 500, calls: 1, edit: func(p *BoundMessagePage) { p.Messages[0].LastAttempt.EndpointID = "ep_other" }},
		{name: "latest attempt without complete window", opts: MessageListQuery{50, true}, status: 500, calls: 1, edit: func(p *BoundMessagePage) { p.Messages[0].AttemptCount = nil }},
		{name: "duplicate delivery", opts: MessageListQuery{50, true}, status: 500, calls: 1, edit: func(p *BoundMessagePage) { p.Messages[1].MessageID = p.Messages[0].MessageID }},
		{name: "provider bypassed bound", query: "?limit=2", opts: MessageListQuery{2, true}, status: 500, calls: 1},
		{name: "confirmed endpoint absence", opts: MessageListQuery{50, true}, status: 404, calls: 1, readErr: ErrWebhookGone, wire: "WebhookNotFound"},
		{name: "confirmed provider throttling", opts: MessageListQuery{50, true}, status: 503, calls: 1, readErr: ErrProviderBusy, wire: "Unavailable"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			org := uuid.New()
			app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
			group := app.Group("/api", func(c fiber.Ctx) error {
				p := &principal.Principal{Kind: principal.KindOrganization, OrganizationID: org, UserID: uuid.New(),
					Scopes: []string{scope.Read(scope.Webhooks)}, Token: "private bearer"}
				c.SetContext(principal.ContextWithPrincipal(c.Context(), p))
				return c.Next()
			})
			calls := 0
			RegisterEndpointMessages(group, &reader{t: t, org: org, grant: true}, messagesReaderFunc(func(ctx context.Context, gotOrg uuid.UUID, alias string, query MessageListQuery) (BoundMessagePage, error) {
				calls++
				require.Equal(t, org, gotOrg)
				require.Equal(t, "owned.uid", alias)
				require.Equal(t, tc.opts, query)
				_, hasPrincipal := principal.FromContext(ctx)
				require.False(t, hasPrincipal)
				deadline, bounded := ctx.Deadline()
				require.True(t, bounded && !deadline.IsZero())
				const hook = "ep_fixture"
				next := stamp.Add(time.Second)
				p := BoundMessagePage{Organization: org, RequestedEndpoint: alias, HasMore: true,
					Endpoint: MessageListEndpoint{ID: hook, URL: "https://example.invalid/webhook", CreatedAt: stamp, UpdatedAt: stamp},
					Messages: []EndpointMessage{
						{EndpointID: hook, MessageID: "msg_pending", Timestamp: stamp, Status: "pending", NextAttempt: &next,
							AttemptCount: new(1), LastAttempt: &ListedAttempt{EndpointID: hook, MessageID: "msg_pending", ID: "atm_fixture", Timestamp: stamp, Status: "fail", TriggerType: "scheduled"}},
						{EndpointID: hook, MessageID: "msg_queued", Timestamp: stamp.Add(-time.Second), Status: "sending", AttemptCount: new(0)},
						{EndpointID: hook, MessageID: "msg_succeeded", Timestamp: stamp.Add(-2 * time.Second), Status: "success"},
					}}
				if tc.edit != nil {
					tc.edit(&p)
				}
				return p, tc.readErr
			}))
			res, err := app.Test(httptest.NewRequest("GET", "/api/webhooks/owned.uid/messages"+tc.query, nil))
			require.NoError(t, err)
			defer res.Body.Close()
			body, err := io.ReadAll(res.Body)
			require.NoError(t, err)
			wire := string(body)
			require.Equal(t, tc.status, res.StatusCode, wire)
			require.Equal(t, tc.calls, calls)
			require.Equal(t, "no-store", res.Header.Get("Cache-Control"))
			require.Contains(t, wire, tc.wire)
			require.NotContains(t, wire, `"payload"`)
			require.NotContains(t, wire, `"response"`)
			if tc.stripCounts {
				require.NotContains(t, wire, "attemptCount")
				require.NotContains(t, wire, "lastAttempt")
			}
			if tc.opts == (MessageListQuery{50, true}) && tc.status == 200 && tc.edit == nil {
				require.Contains(t, wire, `"attemptCount":0`)
				require.Contains(t, wire, `"messageId":"msg_succeeded","eventType":"","timestamp":"2026-12-01T12:29:58.123Z","status":"success"}`)
			}
		})
	}
}
