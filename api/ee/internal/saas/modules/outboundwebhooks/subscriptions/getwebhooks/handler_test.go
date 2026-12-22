package getwebhooks

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
	"time"

	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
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
// them.
func TestHandle_APageThatFailsFailsTheRequest(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name   string
		served int
	}{
		{name: "the first page", served: 0},
		{name: "the second page", served: 1},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			fake, _ := givenWebhooks(t, int(svixhelper.EndpointPageSize)+1)
			fake.ForceAfter("GET /endpoint", tt.served, http.StatusInternalServerError, "")

			webhooks, err := NewHandler(fake.Client()).Handle(contextWithPrincipal())

			require.Error(t, err)
			assert.Nil(t, webhooks)
			assert.True(t, kaitenerrors.Is(err, kaitenerrors.KindInternal))
			assert.Equal(t, "Svix.CommunicationFailure", kaitenerrors.GetCode(err))
			assert.Len(t, fake.Requests(), tt.served+1)
		})
	}
}
