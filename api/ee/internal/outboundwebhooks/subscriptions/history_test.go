package subscriptions

import (
	"context"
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

type organizationHistoryFunc func(context.Context, uuid.UUID, int, int) (BoundHistory, error)

func (f organizationHistoryFunc) ReadOrganizationHistory(ctx context.Context, org uuid.UUID, endpoints, attempts int) (BoundHistory, error) {
	return f(ctx, org, endpoints, attempts)
}

func TestOrganizationHistoryIsBoundedAndOpaqueOnIncompleteEvidence(t *testing.T) {
	for _, tc := range []struct {
		name, wire  string
		edit        func(*BoundHistory)
		readErr     error
		denied      bool
		want, calls int
	}{
		{name: "retains the legacy attempt and text fields", wire: `"responseStatusText":"fixture response"`, want: 200, calls: 1},
		{name: "known unavailable event metadata, not a missing attempt", wire: `"eventType":""`, want: 200, calls: 1,
			edit: func(p *BoundHistory) { p.Attempts[0].EventType, p.Attempts[0].EventTypeGone = "", true }},
		{name: "missing event metadata without proof", want: 500, calls: 1,
			edit: func(p *BoundHistory) { p.Attempts[0].EventType = "" }},
		{name: "wrong tenant", want: 500, calls: 1, edit: func(p *BoundHistory) { p.Organization = uuid.New() }},
		{name: "wrong endpoint", want: 500, calls: 1, edit: func(p *BoundHistory) { p.Attempts[0].EndpointID = "ep_other" }},
		{name: "duplicate endpoint", want: 500, calls: 1, edit: func(p *BoundHistory) { p.Endpoints = append(p.Endpoints, p.Endpoints[0]) }},
		{name: "response text budget exceeded", want: 500, calls: 1,
			edit: func(p *BoundHistory) { p.Attempts[0].Response = strings.Repeat("a", maxHistoryText+1) }},
		{name: "page limits cannot be bypassed by driver", want: 500, calls: 1,
			edit: func(p *BoundHistory) {
				p.Endpoints = append(p.Endpoints, make([]HistoryEndpoint, maxHistoryEndpoints)...)
			}},
		{name: "no installed app is a known empty history", readErr: ErrNoHistoryApplication, wire: `{"history":[]}`, want: 200, calls: 1},
		{name: "scoped endpoint gone is not an absent app", readErr: ErrWebhookGone, want: 500, calls: 1},
		{name: "typed throttle", readErr: ErrProviderBusy, want: 503, calls: 1, wire: "GetHistory.Unavailable"},
		{name: "typed metadata outage", readErr: ErrHistoryEventType, want: 500, calls: 1, wire: "GetHistory.EventTypeLookupFailed"},
		{name: "untrusted driver error", readErr: errors.New("private response body with 404"), want: 500, calls: 1, wire: "GetHistory.LookupFailed"},
		{name: "legacy entitlement gate precedes history", denied: true, want: 403, wire: "Webhooks.NotEntitled"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			org := uuid.New()
			app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
			group := app.Group("/api", func(c fiber.Ctx) error {
				p := &principal.Principal{Kind: principal.KindOrganization, OrganizationID: org, UserID: uuid.New(),
					Scopes: []string{scope.Read(scope.Webhooks)}, Token: "private caller token"}
				c.SetContext(principal.ContextWithPrincipal(c.Context(), p))
				return c.Next()
			})
			guard := &reader{t: t, org: org, grant: !tc.denied}
			calls := 0
			RegisterOrganizationHistory(group, guard, organizationHistoryFunc(func(ctx context.Context, gotOrg uuid.UUID, endpoints, attempts int) (BoundHistory, error) {
				calls++
				require.Equal(t, org, gotOrg)
				require.Equal(t, 32, endpoints)
				require.Equal(t, 50, attempts)
				_, hasBearer := principal.FromContext(ctx)
				require.False(t, hasBearer)
				_, bounded := ctx.Deadline()
				require.True(t, bounded)
				p := BoundHistory{Organization: org, Endpoints: []HistoryEndpoint{{ID: "ep_fixture", URL: "https://example.invalid"}},
					Attempts: []HistoryAttempt{{EventType: "com.kaiten.license.v1.created", DeliveryAttempt: DeliveryAttempt{
						EndpointID: "ep_fixture", MessageID: "msg_fixture", ID: "atm_fixture", Timestamp: stamp, Status: "fail",
						TriggerType: "manual", ResponseStatusCode: 403, Response: "fixture response"}}}}
				if tc.edit != nil {
					tc.edit(&p)
				}
				return p, tc.readErr
			}))
			RegisterMetadata(group, guard, guard)
			res, err := app.Test(httptest.NewRequest("GET", "/api/webhooks/history?organization=other", nil))
			require.NoError(t, err)
			defer res.Body.Close()
			body, err := io.ReadAll(res.Body)
			require.NoError(t, err)
			wire := string(body)
			require.Equal(t, tc.want, res.StatusCode, wire)
			require.Equal(t, tc.calls, calls)
			require.Zero(t, guard.providerCalls, "static history must not fall through to webhook-id route")
			require.Equal(t, "no-store", res.Header.Get("Cache-Control"))
			require.Contains(t, wire, tc.wire)
			require.NotContains(t, wire, "private")
			if tc.want != 200 {
				require.NotContains(t, wire, "fixture response")
			}
		})
	}
}
