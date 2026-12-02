package getwebhooks

import (
	"context"
	"testing"
	"time"

	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/svix/svix-webhooks/go/models"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/svix/svixtest"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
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
