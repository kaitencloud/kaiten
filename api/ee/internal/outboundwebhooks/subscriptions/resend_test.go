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

	"github.com/kaitencloud/kaiten/api/ee/internal/outboundwebhooks/delivery"
	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/kaitencloud/kaiten/api/pkg/fiberapi"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
)

type resendFunc func(context.Context, delivery.ResendRequest) (delivery.ResendOutcome, error)

func (f resendFunc) Resend(ctx context.Context, request delivery.ResendRequest) (delivery.ResendOutcome, error) {
	return f(ctx, request)
}

func TestResendCutoverContract(t *testing.T) {
	const key = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
	for _, tc := range []struct {
		name, keys, message, suffix, body, wire string
		outcome                                 delivery.ResendOutcome
		err                                     error
		edit                                    func(*principal.Principal)
		status                                  int
		called, noPrincipal                     bool
	}{
		{name: "queued uses legacy response", keys: key, outcome: delivery.ResendQueued, status: 202, called: true, wire: `"messageId":"msg_fixture","webhookId":"owned.uid"`},
		{name: "missing stable key requires upgrade", status: 409, wire: "UpdateRequired"},
		{name: "aliases not accepted", keys: strings.ToUpper(key), status: 400, wire: "InvalidRequestId"},
		{name: "duplicate header", keys: key + " " + key, status: 400, wire: "InvalidRequestId"},
		{name: "comma joined keys", keys: key + "," + key, status: 400, wire: "InvalidRequestId"},
		{name: "legacy event IDs are not message IDs", keys: key, message: "evt_fixture", status: 400, wire: "InvalidMessageID"},
		{name: "body cannot select tenant", keys: key, body: "{}", status: 400, wire: "UnexpectedInput"},
		{name: "query cannot select scope", keys: key, suffix: "?tenant=other", status: 400, wire: "UnexpectedInput"},
		{name: "no principal", keys: key, noPrincipal: true, status: 401},
		{name: "machine", keys: key, edit: func(p *principal.Principal) { p.OrganizationTokenID = uuid.New() }, status: 403},
		{name: "wrong tenant", keys: key, edit: func(p *principal.Principal) { p.OrganizationID = uuid.New() }, status: 401},
		{name: "read-only user", keys: key, edit: func(p *principal.Principal) { p.Scopes = []string{scope.Read(scope.Webhooks)} }, status: 403},
		{name: "not on target", keys: key, outcome: delivery.ResendNotDelivered, status: 404, called: true, wire: "NotDelivered"},
		{name: "no payload", keys: key, outcome: delivery.ResendNoPayload, status: 409, called: true, wire: "PayloadUnavailable"},
		{name: "confirmed refusal", keys: key, outcome: delivery.ResendRefused, status: 409, called: true, wire: "Refused"},
		{name: "confirmed rate limit", keys: key, outcome: delivery.ResendRateLimited, status: 503, called: true, wire: `ResendWebhookMessage.Unavailable`},
		{name: "authority outage", keys: key, outcome: delivery.ResendPrecheckUnavailable, status: 503, called: true, wire: "VerificationUnavailable"},
		{name: "known paid denial", keys: key, outcome: delivery.ResendIneligible, status: 403, called: true, wire: "Webhooks.NotEntitled"},
		{name: "unknown after starting", keys: key, outcome: delivery.ResendHeld, status: 409, called: true, wire: "Indeterminate"},
		{name: "unconfirmed commit", keys: key, err: delivery.ErrResendIndeterminate, status: 409, called: true, wire: "Indeterminate"},
		{name: "unknown driver error redacted", keys: key, err: errors.New("private provider information"), status: 409, called: true, wire: "Indeterminate"},
		{name: "changed current authorization", keys: key, err: delivery.ErrResendNotAuthorized, status: 403, called: true, wire: "NotAuthorized"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
			p := &principal.Principal{Kind: principal.KindOrganization, UserID: uuid.New(),
				OrganizationID: externalid.DeriveOrganizationID("org_fixture"), Scopes: []string{scope.Write(scope.Webhooks)},
				Provisioning: principal.Provisioning{Subject: "user_fixture", ExternalOrganizationID: "org_fixture"}}
			if tc.edit != nil {
				tc.edit(p)
			}
			group := app.Group("/api", func(c fiber.Ctx) error {
				if !tc.noPrincipal {
					c.SetContext(principal.ContextWithPrincipal(c.Context(), p))
				}
				return c.Next()
			})
			calls := 0
			RegisterJournaledResend(group, resendFunc(func(ctx context.Context, got delivery.ResendRequest) (delivery.ResendOutcome, error) {
				calls++
				_, hasDeadline := ctx.Deadline()
				require.True(t, hasDeadline)
				require.Equal(t, delivery.ResendRequest{Actor: p.UserID, Organization: p.OrganizationID, RequestID: uuid.MustParse(key),
					Endpoint: "owned.uid", Message: "msg_fixture"}, got)
				return tc.outcome, tc.err
			}))
			message := tc.message
			if message == "" {
				message = "msg_fixture"
			}
			req := httptest.NewRequest("POST", "/api/webhooks/owned.uid/messages/"+message+"/resend"+tc.suffix, strings.NewReader(tc.body))
			for _, value := range strings.Fields(tc.keys) {
				req.Header.Add(resendKey, value)
			}
			req.Header.Set("X-Organization-Id", uuid.NewString())
			res, err := app.Test(req)
			require.NoError(t, err)
			defer res.Body.Close()
			body, err := io.ReadAll(res.Body)
			require.NoError(t, err)
			require.Equal(t, tc.status, res.StatusCode, string(body))
			require.Equal(t, "no-store", res.Header.Get("Cache-Control"))
			require.Contains(t, string(body), tc.wire)
			require.NotContains(t, string(body), "private provider information")
			if tc.called {
				require.Equal(t, 1, calls)
			} else {
				require.Zero(t, calls)
			}
		})
	}
}
