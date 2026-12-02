package createwebhook

import (
	"context"
	"testing"

	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/svix/svixtest"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/chatformat"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
)

var testAppID = externalid.DeriveOrganizationID("org_test").String()

func TestRedactedURLHost(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name string
		url  string
		want string
	}{
		{
			name: "slack incoming webhook — path segment is the credential and must not appear",
			url:  "https://hooks.slack.com/services/test-team/test-bot/fixture",
			want: "https://hooks.slack.com",
		},
		{
			name: "generic https endpoint",
			url:  "https://example.com/webhooks/inbound?token=secret",
			want: "https://example.com",
		},
		{
			name: "invalid url",
			url:  "not a url",
			want: "invalid-url",
		},
		{
			name: "empty string",
			url:  "",
			want: "invalid-url",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			got := redactedURLHost(tt.url)
			assert.Equal(t, tt.want, got)
			assert.NotContains(t, got, "services", "must never leak the credential-bearing path")
			assert.NotContains(t, got, "token", "must never leak query parameters")
		})
	}
}

// These four validation/auth checks all return before Handle ever touches
// h.svixClient, so a Handler with a nil client is safe to exercise them
// directly -- no fake Svix server needed.

// givenAuthenticatedCaller returns a context carrying a principal, so a
// validation test fails on the field under test rather than on the missing
// caller that would otherwise short-circuit it.
func givenAuthenticatedCaller() context.Context {
	return principal.ContextWithPrincipal(context.Background(), &principal.Principal{
		ExternalOrganizationID: "org_test",
		Scopes:                 []string{"write:webhooks"},
	})
}

func TestHandle_RejectsMissingURL(t *testing.T) {
	t.Parallel()

	h := NewHandler(nil)

	_, err := h.Handle(givenAuthenticatedCaller(), &Command{EventTypes: []string{"com.kaiten.customer.v1.created"}})

	require.Error(t, err)
	assert.True(t, kaitenerrors.IsValidation(err))
}

func TestHandle_RejectsMissingEventTypes(t *testing.T) {
	t.Parallel()

	h := NewHandler(nil)

	_, err := h.Handle(givenAuthenticatedCaller(), &Command{URL: "https://example.com/webhook"})

	require.Error(t, err)
	assert.True(t, kaitenerrors.IsValidation(err))
}

func TestHandle_RejectsMissingPrincipal(t *testing.T) {
	t.Parallel()

	h := NewHandler(nil)

	_, err := h.Handle(context.Background(), &Command{
		URL:        "https://example.com/webhook",
		EventTypes: []string{"com.kaiten.customer.v1.created"},
	})

	require.Error(t, err)
	assert.True(t, kaitenerrors.IsUnauthorized(err))
}

func TestHandle_ValidationRunsBeforeThePrincipalCheck(t *testing.T) {
	t.Parallel()

	// A request missing BOTH the principal and the url must fail on the url --
	// confirms the ordering in Handle hasn't silently flipped, which would
	// surface as a confusing 401 for a caller that simply forgot the field.
	// The context here is deliberately bare, which is the only thing that
	// distinguishes this from TestHandle_RejectsMissingURL above.
	h := NewHandler(nil)

	_, err := h.Handle(context.Background(), &Command{EventTypes: []string{"com.kaiten.customer.v1.created"}})

	require.Error(t, err)
	assert.True(t, kaitenerrors.IsValidation(err), "expected a validation error, got %v", err)
}

// TestHandle_RejectsEventNames pins that a subscription names events by type.
// A name such as CUSTOMER_CREATION -- what the console sent before -- would
// reach Svix as a filter that matches nothing, so it is refused, and the
// message names it.
func TestHandle_RejectsEventNames(t *testing.T) {
	t.Parallel()

	h := NewHandler(nil)

	_, err := h.Handle(givenAuthenticatedCaller(), &Command{
		URL:        "https://example.com/webhook",
		EventTypes: []string{"CUSTOMER_CREATION", "com.kaiten.customer.v1.created"},
	})

	require.Error(t, err)
	assert.True(t, kaitenerrors.IsValidation(err))
	assert.Contains(t, err.Error(), "CUSTOMER_CREATION")
	assert.NotContains(t, err.Error(), "com.kaiten.customer.v1.created", "only the invalid entries are named")
}

// A Slack or Google Chat incoming webhook refuses the event as published, so
// creating one also enables the transformation that rewrites each delivery as
// that service's message.
func TestHandle_CreatingAChatEndpointAppliesItsTransformer(t *testing.T) {
	t.Parallel()

	for _, url := range []string{
		"https://hooks.slack.com/services/test-team/test-bot/fixture",
		"https://chat.googleapis.com/v1/spaces/AAAAAAAAAAA/messages?key=k&token=t",
	} {
		t.Run(url, func(t *testing.T) {
			t.Parallel()

			fake := svixtest.New(t, testAppID)

			webhook, err := NewHandler(fake.Client()).Handle(givenAuthenticatedCaller(), &Command{
				URL:        url,
				EventTypes: []string{"com.kaiten.customer.v1.created"},
			})

			require.NoError(t, err)
			assert.Equal(t, []string{
				"POST /endpoint",
				"PATCH /endpoint/" + webhook.ID + "/transformation",
			}, fake.RequestLines())
			_, code := chatformat.For(url)
			assert.Equal(t, svixtest.Transformation{Code: code, Enabled: true}, fake.TransformationOf(webhook.ID))
		})
	}
}

// Any other endpoint receives the event as published: no transformation.
func TestHandle_CreatingAnyOtherEndpointAppliesNoTransformer(t *testing.T) {
	t.Parallel()

	fake := svixtest.New(t, testAppID)

	webhook, err := NewHandler(fake.Client()).Handle(givenAuthenticatedCaller(), &Command{
		URL:        "https://example.com/kaiten-webhook",
		EventTypes: []string{"com.kaiten.customer.v1.created"},
	})

	require.NoError(t, err)
	assert.Equal(t, "https://example.com/kaiten-webhook", webhook.URL)
	assert.Equal(t, []string{"POST /endpoint"}, fake.RequestLines())
	assert.Equal(t, "2026-11-26T09:00:01Z", webhook.CreatedAt, "RFC 3339, not Go's time.String()")
	assert.Equal(t, "2026-11-26T09:00:01Z", webhook.UpdatedAt)
}
