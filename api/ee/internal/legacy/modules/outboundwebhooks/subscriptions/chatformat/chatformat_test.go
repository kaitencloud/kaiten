package chatformat

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/svix/svix-webhooks/go/models"

	svixhelper "github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/svix"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/svix/svixtest"
)

// TestFor pins which endpoints get their deliveries rewritten: a chat incoming
// webhook refuses the event as published, and every other endpoint must keep
// receiving exactly that. The console mirrors these rules; a change here is a
// change there.
func TestFor(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name        string
		url         string
		wantService string
		wantCode    string
	}{
		{
			name:        "slack incoming webhook",
			url:         "https://hooks.slack.com/services/test-team/test-bot/fixture",
			wantService: "Slack",
			wantCode:    slackTransformerCode,
		},
		{
			name:        "google chat incoming webhook",
			url:         "https://chat.googleapis.com/v1/spaces/AAAAAAAAAAA/messages?key=k&token=t",
			wantService: "Google Chat",
			wantCode:    googleChatTransformerCode,
		},
		{
			name: "slack workflow builds its own message from the event",
			url:  "https://hooks.slack.com/workflows/T00000000/A00000000/000000000000/XXXXXXXX",
		},
		{
			name: "any other endpoint",
			url:  "https://example.com/kaiten-webhook",
		},
		{
			name: "the match is case-sensitive",
			url:  "https://HOOKS.SLACK.COM/services/T00000000/B00000000/XXXXXXXX",
		},
		{
			name: "the trailing slash is part of the pattern",
			url:  "https://hooks.slack.com/services",
		},
		{
			// Documented, not desired: the test is a substring match on the raw
			// URL, and the console mirrors it as such.
			name:        "the pattern inside another host's query string still matches",
			url:         "https://example.com/hook?next=hooks.slack.com/services/T0/B0/X",
			wantService: "Slack",
			wantCode:    slackTransformerCode,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			service, code := For(tt.url)

			assert.Equal(t, tt.wantService, service)
			assert.Equal(t, tt.wantCode, code)
		})
	}

	assert.NotEmpty(t, slackTransformerCode, "the Slack transformer must be embedded")
	assert.NotEmpty(t, googleChatTransformerCode, "the Google Chat transformer must be embedded")
}

const appID = "app_test"

func givenEndpoint(t *testing.T) *svixtest.Server {
	t.Helper()
	fake := svixtest.New(t, appID)
	fake.AddEndpoint(models.EndpointOut{Id: "ep_1", Url: "https://example.com/hook"})
	return fake
}

func TestApply(t *testing.T) {
	t.Parallel()

	t.Run("enables the transformation of the chat service behind the URL", func(t *testing.T) {
		t.Parallel()
		fake := givenEndpoint(t)

		err := Apply(context.Background(), fake.Client(), appID, "ep_1", "https://chat.googleapis.com/v1/spaces/A/messages?key=k")

		require.NoError(t, err)
		requests := fake.Requests()
		require.Len(t, requests, 1)
		assert.Equal(t, "PATCH /endpoint/ep_1/transformation", requests[0].String())
		assert.JSONEq(t, `{"code":`+quote(t, googleChatTransformerCode)+`,"enabled":true}`, string(requests[0].Body))
	})

	t.Run("does nothing for any other URL", func(t *testing.T) {
		t.Parallel()
		fake := givenEndpoint(t)

		err := Apply(context.Background(), fake.Client(), appID, "ep_1", "https://example.com/hook")

		require.NoError(t, err)
		assert.Empty(t, fake.Requests())
	})

	t.Run("returns Svix's error", func(t *testing.T) {
		t.Parallel()
		fake := givenEndpoint(t)
		fake.Force("PATCH /endpoint/ep_1/transformation", http.StatusInternalServerError, "")

		err := Apply(context.Background(), fake.Client(), appID, "ep_1", "https://hooks.slack.com/services/test-team/test-bot/fixture")

		assert.Equal(t, http.StatusInternalServerError, svixhelper.Status(err))
	})
}

func TestDisable(t *testing.T) {
	t.Parallel()

	t.Run("sends exactly enabled:false", func(t *testing.T) {
		t.Parallel()
		fake := givenEndpoint(t)
		fake.SetTransformation("ep_1", svixtest.Transformation{Code: slackTransformerCode, Enabled: true})

		err := Disable(context.Background(), fake.Client(), appID, "ep_1")

		require.NoError(t, err)
		requests := fake.Requests()
		require.Len(t, requests, 1)
		assert.Equal(t, "PATCH /endpoint/ep_1/transformation", requests[0].String())
		assert.JSONEq(t, `{"enabled":false}`, string(requests[0].Body))
		assert.False(t, fake.TransformationOf("ep_1").Enabled)
	})

	t.Run("returns Svix's error", func(t *testing.T) {
		t.Parallel()
		fake := givenEndpoint(t)
		fake.Force("PATCH /endpoint/ep_1/transformation", http.StatusBadGateway, "")

		err := Disable(context.Background(), fake.Client(), appID, "ep_1")

		assert.Equal(t, http.StatusBadGateway, svixhelper.Status(err))
	})
}

func quote(t *testing.T, s string) string {
	t.Helper()
	b, err := json.Marshal(s)
	require.NoError(t, err)
	return string(b)
}
