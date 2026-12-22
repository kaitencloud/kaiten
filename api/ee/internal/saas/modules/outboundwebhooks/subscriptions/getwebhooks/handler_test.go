package getwebhooks

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	fiberapi "github.com/kaitencloud/kaiten/api/pkg/fiberapi"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	svix "github.com/svix/svix-webhooks/go"
	"github.com/svix/svix-webhooks/go/models"

	svixhelper "github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/svix"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/svix/svixtest"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/platform/principal"
)

// The principal check returns before Handle ever touches h.svixClient, so a
// Handler with a nil client is safe to exercise it directly -- no fake
// Svix server needed.
func TestHandle_RejectsMissingPrincipal(t *testing.T) {
	t.Parallel()

	h := NewHandler(nil)

	_, err := h.Handle(context.Background())

	require.Error(t, err)
	assert.True(t, kaitenerrors.IsUnauthorized(err))
}

// Timestamps are RFC 3339 in UTC, not Go's time.String() text.
func TestHandle_ListsTimestampsAsRFC3339(t *testing.T) {
	t.Parallel()

	fake := svixtest.New(t, externalid.DeriveOrganizationID("org_test").String())
	fake.AddEndpoint(models.EndpointOut{
		Id:          "ep_1",
		Url:         "https://example.com/webhook",
		FilterTypes: []string{"com.kaiten.customer.v1.created"},
		CreatedAt:   time.Date(2026, time.February, 25, 11, 11, 12, 123000000, time.FixedZone("CET", 3600)),
		UpdatedAt:   time.Date(2026, time.November, 26, 9, 0, 0, 0, time.UTC),
	})

	webhooks, err := NewHandler(fake.Client()).Handle(principal.ContextWithPrincipal(context.Background(), &principal.Principal{
		ExternalOrganizationID: "org_test",
		Scopes:                 []string{"read:webhooks"},
	}))

	require.NoError(t, err)
	require.Len(t, webhooks, 1)
	assert.Equal(t, "2026-02-25T10:11:12.123Z", webhooks[0].CreatedAt)
	assert.Equal(t, "2026-11-26T09:00:00Z", webhooks[0].UpdatedAt)
}

var testAppID = externalid.DeriveOrganizationID("org_test").String()

func contextWithPrincipal() context.Context {
	return principal.ContextWithPrincipal(context.Background(), &principal.Principal{
		ExternalOrganizationID: "org_test",
		Scopes:                 []string{"read:webhooks"},
	})
}

// givenWebhooks is an organization's Svix application holding count endpoints,
// ep_0000 the first Svix lists.
func givenWebhooks(t *testing.T, count int) (*svixtest.Server, []string) {
	t.Helper()

	fake := svixtest.New(t, testAppID)
	ids := make([]string, 0, count)
	for i := range count {
		id := fmt.Sprintf("ep_%04d", i)
		fake.AddEndpoint(models.EndpointOut{
			Id:          id,
			Url:         "https://example.com/" + id,
			FilterTypes: []string{"com.kaiten.customer.v1.created"},
		})
		ids = append(ids, id)
	}
	return fake, ids
}

// The answer holds every webhook of the organization, once and in Svix's
// order, however many pages Svix lists them in. It has no cursor, so a webhook
// it left out could not be asked for: an organization with more webhooks than
// one Svix page used to be shown the first page as if it were all of them.
func TestHandle_ListsEveryWebhook(t *testing.T) {
	t.Parallel()

	pageSize := int(svixhelper.EndpointPageSize)
	tests := []struct {
		name         string
		webhooks     int
		wantRequests int
	}{
		{name: "no webhook", webhooks: 0, wantRequests: 1},
		{name: "one webhook", webhooks: 1, wantRequests: 1},
		{name: "one more than Svix lists when no limit is sent", webhooks: svixtest.PageSize + 1, wantRequests: 1},
		{name: "one page of the size asked for, less one", webhooks: pageSize - 1, wantRequests: 1},
		{name: "exactly one page", webhooks: pageSize, wantRequests: 1},
		{name: "one more than a page", webhooks: pageSize + 1, wantRequests: 2},
		{name: "several pages", webhooks: 2*pageSize + 1, wantRequests: 3},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			fake, ids := givenWebhooks(t, tt.webhooks)

			webhooks, err := NewHandler(fake.Client()).Handle(contextWithPrincipal())

			require.NoError(t, err)
			got := make([]string, 0, len(webhooks))
			for _, webhook := range webhooks {
				got = append(got, webhook.ID)
			}
			assert.Equal(t, ids, got)
			assert.Len(t, fake.Requests(), tt.wantRequests)

			// A list on the wire, [] when there is no webhook, never null.
			body, err := json.Marshal(webhooks)
			require.NoError(t, err)
			if tt.webhooks == 0 {
				assert.JSONEq(t, `[]`, string(body))
			}
		})
	}
}

// Each webhook carries what Svix holds for it, on a later page as on the first.
func TestHandle_AWebhookPastTheFirstPageIsWhole(t *testing.T) {
	t.Parallel()

	fake, ids := givenWebhooks(t, int(svixhelper.EndpointPageSize)+1)

	webhooks, err := NewHandler(fake.Client()).Handle(contextWithPrincipal())

	require.NoError(t, err)
	require.Len(t, webhooks, len(ids))
	last := webhooks[len(webhooks)-1]
	assert.Equal(t, "ep_0250", last.ID)
	assert.Equal(t, "https://example.com/ep_0250", last.URL)
	assert.Equal(t, []string{"com.kaiten.customer.v1.created"}, last.EventTypes)
}

// An organization that never configured a webhook has no Svix application:
// Svix answers 404, and the organization has an empty list, not an error.
func TestHandle_NoSvixApplicationIsAnEmptyList(t *testing.T) {
	t.Parallel()

	fake, _ := givenWebhooks(t, 0)
	fake.Force("GET /endpoint", http.StatusNotFound, "")

	webhooks, err := NewHandler(fake.Client()).Handle(contextWithPrincipal())

	require.NoError(t, err)
	body, err := json.Marshal(webhooks)
	require.NoError(t, err)
	assert.JSONEq(t, `[]`, string(body))
}

// A page Svix fails to list fails the request, on a later page as on the
// first: the webhooks already read are not answered as if they were all of
// them. The answer follows the status Svix gave: a 429 is the shared Svix key
// over its rate, a 503 worth retrying and not the caller's 429; anything else
// is a listing that failed.
func TestHandle_APageThatFailsFailsTheRequest(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name       string
		served     int
		status     int
		wantStatus int
		wantCode   string
	}{
		{name: "the first page", served: 0, status: http.StatusInternalServerError, wantStatus: http.StatusInternalServerError, wantCode: "GetWebhooks.LookupFailed"},
		{name: "the second page", served: 1, status: http.StatusInternalServerError, wantStatus: http.StatusInternalServerError, wantCode: "GetWebhooks.LookupFailed"},
		{name: "the first page, a gateway failing", served: 0, status: http.StatusBadGateway, wantStatus: http.StatusInternalServerError, wantCode: "GetWebhooks.LookupFailed"},
		{name: "the first page, svix over its rate", served: 0, status: http.StatusTooManyRequests, wantStatus: http.StatusServiceUnavailable, wantCode: "GetWebhooks.Unavailable"},
		{name: "the second page, svix over its rate", served: 1, status: http.StatusTooManyRequests, wantStatus: http.StatusServiceUnavailable, wantCode: "GetWebhooks.Unavailable"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			fake, _ := givenWebhooks(t, int(svixhelper.EndpointPageSize)+1)
			fake.ForceAfter("GET /endpoint", tt.served, tt.status, "")

			webhooks, err := NewHandler(fake.Client()).Handle(contextWithPrincipal())

			require.Error(t, err)
			assert.Nil(t, webhooks)
			assert.Equal(t, tt.wantCode, kaitenerrors.GetCode(err))
			assert.Equal(t, tt.wantStatus, kaitenerrors.GetHTTPStatus(err))
			assert.Equal(t, tt.status, svixhelper.Status(err), "the Svix error is the cause")
			assert.Len(t, fake.Requests(), tt.served+1)
		})
	}
}

// unreachableSvix is a Svix client whose every request fails before any
// answer: its server is closed.
func unreachableSvix(t *testing.T) *svix.Svix {
	t.Helper()

	server := httptest.NewServer(http.NotFoundHandler())
	serverURL, err := url.Parse(server.URL)
	require.NoError(t, err)
	server.Close()

	client, err := svix.New("testsk_fake", &svix.SvixOptions{ServerUrl: serverURL, RetrySchedule: &[]time.Duration{}})
	require.NoError(t, err)
	return client
}

// organizationWhoseApplicationIDHolds returns an organization whose Svix
// application id contains text, and that id.
func organizationWhoseApplicationIDHolds(t *testing.T, text string) (organizationID, appID string) {
	t.Helper()

	for i := range 100_000 {
		organizationID = fmt.Sprintf("org_%d", i)
		appID = externalid.DeriveOrganizationID(organizationID).String()
		if strings.Contains(appID, text) {
			return organizationID, appID
		}
	}
	t.Fatalf("no organization whose application id holds %q", text)
	return "", ""
}

// A Svix that cannot be reached is a listing that failed, never an
// organization with no webhook -- including for the organization whose
// application id contains "404". The transport error names the request URL,
// and the URL the application id: read from its text, as it used to be, the
// error passed for a missing application and the answer was an empty list.
func TestHandle_AnUnreachableSvixIsNotAnEmptyList(t *testing.T) {
	t.Parallel()

	organizationID, appID := organizationWhoseApplicationIDHolds(t, "404")
	ctx := principal.ContextWithPrincipal(context.Background(), &principal.Principal{
		ExternalOrganizationID: organizationID,
		Scopes:                 []string{"read:webhooks"},
	})

	webhooks, err := NewHandler(unreachableSvix(t)).Handle(ctx)

	require.Error(t, err)
	assert.Nil(t, webhooks)
	require.Contains(t, err.Error(), appID, "the transport error names the application id")
	assert.Equal(t, "GetWebhooks.LookupFailed", kaitenerrors.GetCode(err))
	assert.Equal(t, http.StatusInternalServerError, kaitenerrors.GetHTTPStatus(err))
}

// serve runs the route with an authenticated caller and returns the status
// and body it answers.
func serve(t *testing.T, client *svix.Svix) (int, string) {
	t.Helper()

	app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
	app.Use(func(c fiber.Ctx) error {
		c.SetContext(contextWithPrincipal())
		return c.Next()
	})
	RegisterEndpoint(app, NewHandler(client))

	resp, err := app.Test(httptest.NewRequest(http.MethodGet, "/webhooks", nil))
	require.NoError(t, err)
	t.Cleanup(func() { _ = resp.Body.Close() })
	body, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	return resp.StatusCode, string(body)
}

// A failed listing reaches the caller with the route's code and none of its
// cause: not what Svix said, and not the request URL a transport error names,
// which holds the address of the webhook service and the application id.
func TestGetWebhooks_ThroughTheRouter_AFailureWithholdsItsCause(t *testing.T) {
	t.Parallel()

	code := func(t *testing.T, body string) string {
		t.Helper()
		var problem struct {
			Code string `json:"code"`
		}
		require.NoError(t, json.Unmarshal([]byte(body), &problem), body)
		return problem.Code
	}

	t.Run("svix failing", func(t *testing.T) {
		t.Parallel()
		fake, _ := givenWebhooks(t, 1)
		fake.Force("GET /endpoint", http.StatusInternalServerError, `{"code":"x","detail":"svix internals"}`)

		status, body := serve(t, fake.Client())

		assert.Equal(t, http.StatusInternalServerError, status)
		assert.Equal(t, "GetWebhooks.LookupFailed", code(t, body))
		assert.NotContains(t, body, "svix internals")
		assert.NotContains(t, body, "status code")
	})

	t.Run("svix over its rate", func(t *testing.T) {
		t.Parallel()
		fake, _ := givenWebhooks(t, 1)
		fake.Force("GET /endpoint", http.StatusTooManyRequests, "")

		status, body := serve(t, fake.Client())

		assert.Equal(t, http.StatusServiceUnavailable, status)
		assert.Equal(t, "GetWebhooks.Unavailable", code(t, body))
	})

	t.Run("svix out of reach", func(t *testing.T) {
		t.Parallel()

		status, body := serve(t, unreachableSvix(t))

		assert.Equal(t, http.StatusInternalServerError, status)
		assert.Equal(t, "GetWebhooks.LookupFailed", code(t, body))
		assert.NotContains(t, body, testAppID)
		assert.NotContains(t, body, "127.0.0.1")
	})

	t.Run("no svix application", func(t *testing.T) {
		t.Parallel()
		fake, _ := givenWebhooks(t, 0)
		fake.Force("GET /endpoint", http.StatusNotFound, "")

		status, body := serve(t, fake.Client())

		assert.Equal(t, http.StatusOK, status)
		assert.JSONEq(t, `[]`, body)
	})
}
