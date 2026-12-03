package subscriptions

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/fiberapi"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
)

type detailReaderFunc func(context.Context, uuid.UUID, string, string) (ScopedDetail, error)

func (f detailReaderFunc) ReadDeliveryDetail(ctx context.Context, org uuid.UUID, ep, msg string) (ScopedDetail, error) {
	return f(ctx, org, ep, msg)
}

func TestDeliveryDetailOnlyShowsOneOwnedEndpoint(t *testing.T) {
	for _, tc := range []struct {
		name, message, wire string
		edit                func(*ScopedDetail)
		readErr             error
		denied, noScope     bool
		want, reads         int
	}{
		{name: "owned response text and event data", wire: `"payloadAvailable":true`, want: 200, reads: 1},
		{name: "expired payload retains known delivery", edit: func(d *ScopedDetail) { d.Payload, d.Timestamp, d.Attempts = nil, nil, nil },
			wire: `"payloadAvailable":false,"payload":null,"chatService":"Slack","attempts":[]`, want: 200, reads: 1},
		{name: "another tenant", edit: func(d *ScopedDetail) { d.Organization = uuid.New() }, want: 500, reads: 1},
		{name: "another endpoint alias", edit: func(d *ScopedDetail) { d.RequestedEndpoint = "other-uid" }, want: 500, reads: 1},
		{name: "wrong endpoint in one attempt", edit: func(d *ScopedDetail) { d.Attempts[0].EndpointID = "ep_other" }, want: 500, reads: 1},
		{name: "wrong message in one attempt", edit: func(d *ScopedDetail) { d.Attempts[0].MessageID = "msg_other" }, want: 500, reads: 1},
		{name: "unsupported body shape", edit: func(d *ScopedDetail) { d.Payload = json.RawMessage(`[1,2]`) }, want: 500, reads: 1},
		{name: "payload cap", edit: func(d *ScopedDetail) { d.Payload = append(d.Payload, []byte(strings.Repeat(" ", maxDetailPayload))...) }, want: 500, reads: 1},
		{name: "attempt text cap", edit: func(d *ScopedDetail) { d.Attempts[0].Response = strings.Repeat("a", maxDetailText+1) }, want: 500, reads: 1},
		{name: "attempt count cap", edit: func(d *ScopedDetail) { d.Attempts = append(d.Attempts, make([]DeliveryAttempt, maxDetailAttempts)...) }, want: 500, reads: 1},
		{name: "invalid event ID alias", message: "evt_fixture", want: 400, wire: "InvalidMessageID"},
		{name: "absent endpoint", readErr: ErrWebhookGone, want: 404, reads: 1, wire: "WebhookNotFound"},
		{name: "absent message", readErr: ErrMessageGone, want: 404, reads: 1, wire: "MessageNotFound"},
		{name: "no proven delivery to endpoint", readErr: ErrNotDeliveredToHook, want: 404, reads: 1, wire: "NotDelivered"},
		{name: "provider rate limit", readErr: ErrProviderBusy, want: 503, reads: 1, wire: "Unavailable"},
		{name: "unrecognized provider error is not 404", readErr: errors.New("private driver detail, 404"), want: 500, reads: 1, wire: "LookupFailed"},
		{name: "grant denied", denied: true, want: 403, wire: "Webhooks.NotEntitled"},
		{name: "scope denied", noScope: true, want: 403},
	} {
		t.Run(tc.name, func(t *testing.T) {
			org := uuid.New()
			app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
			group := app.Group("/api", func(c fiber.Ctx) error {
				p := &principal.Principal{Kind: principal.KindOrganization, UserID: uuid.New(), OrganizationID: org, Token: "private bearer"}
				if !tc.noScope {
					p.Scopes = []string{scope.Read(scope.Webhooks)}
				}
				c.SetContext(principal.ContextWithPrincipal(c.Context(), p))
				return c.Next()
			})
			calls := 0
			RegisterDeliveryDetail(group, &reader{t: t, org: org, grant: !tc.denied}, detailReaderFunc(func(ctx context.Context, gotOrg uuid.UUID, ep, msg string) (ScopedDetail, error) {
				calls++
				require.Equal(t, org, gotOrg)
				require.Equal(t, "owned-uid", ep)
				require.Equal(t, "msg_fixture", msg)
				_, bounded := ctx.Deadline()
				require.True(t, bounded)
				_, hasBearer := principal.FromContext(ctx)
				require.False(t, hasBearer)
				d := ScopedDetail{Organization: org, RequestedEndpoint: ep, EndpointID: "ep_canonical", MessageID: msg,
					Payload: json.RawMessage(`{"data":"fixture payload"}`), Timestamp: &stamp, ChatService: "Slack",
					Attempts: []DeliveryAttempt{{EndpointID: "ep_canonical", MessageID: msg, ID: "atm_test", Timestamp: stamp, Status: "fail", TriggerType: "scheduled",
						Response: "fixture response", ResponseStatusCode: 403}}}
				if tc.edit != nil {
					tc.edit(&d)
				}
				return d, tc.readErr
			}))
			msg := tc.message
			if msg == "" {
				msg = "msg_fixture"
			}
			req := httptest.NewRequest("GET", "/api/webhooks/owned-uid/messages/"+msg+"?tenant=untrusted", nil)
			res, err := app.Test(req)
			require.NoError(t, err)
			defer res.Body.Close()
			body, err := io.ReadAll(res.Body)
			require.NoError(t, err)
			wire := string(body)
			require.Equal(t, tc.want, res.StatusCode, wire)
			require.Equal(t, tc.reads, calls)
			require.Equal(t, "no-store", res.Header.Get("Cache-Control"))
			require.Contains(t, wire, tc.wire)
			require.NotContains(t, wire, "ep_canonical")
			require.NotContains(t, wire, "private")
			if strings.Contains(wire, `"payloadAvailable":true`) {
				require.Contains(t, wire, "fixture payload")
				require.Contains(t, wire, "fixture response")
				require.Contains(t, wire, "2026-12-01T12:30:00.123Z")
			} else {
				require.NotContains(t, wire, "fixture payload")
				require.NotContains(t, wire, "fixture response")
			}
		})
	}
}
