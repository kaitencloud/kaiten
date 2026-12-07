// Package chatformat keeps a webhook endpoint's Svix transformation in step with
// its URL: an endpoint that is a chat service's incoming webhook (Slack, Google
// Chat) gets the transformation that rewrites each delivery as that service's
// message, and any other endpoint receives the event as published.
//
// Create and update both use it, so an endpoint edited from a chat URL to
// another URL, or the other way round, never keeps the format of its old one.
package chatformat

import (
	"context"
	_ "embed"
	"log/slog"
	"strings"

	svix "github.com/svix/svix-webhooks/go"
	"github.com/svix/svix-webhooks/go/models"
	"github.com/svix/svix-webhooks/go/utils"
)

//go:embed slack_transformer.js
var slackTransformerCode string

//go:embed google_chat_transformer.js
var googleChatTransformerCode string

// For returns the chat service behind url and the Svix transformation that
// rewrites a delivery as that service's message. Both are empty for any other
// URL: the endpoint then receives the event as published. A chat incoming
// webhook accepts only its own message format, so the event itself would be
// refused there.
//
// The test is a plain substring match on the raw URL, Slack first: the
// console mirrors it to tell the user, while they type, that the endpoint
// will receive chat messages, so the two must not disagree.
func For(url string) (service, code string) {
	switch {
	case strings.Contains(url, "hooks.slack.com/services/"):
		return "Slack", slackTransformerCode
	case strings.Contains(url, "chat.googleapis.com/v1/spaces/"):
		return "Google Chat", googleChatTransformerCode
	}
	return "", ""
}

// Apply enables, on the endpoint, the transformation of the chat service
// behind url, replacing whatever code it held. It does nothing when url is
// not a chat service's: an endpoint leaving chat is Disable's case.
//
// It is idempotent, so applying it again to an endpoint that already has it
// is harmless, and repairs one whose transformation was lost.
func Apply(ctx context.Context, client *svix.Svix, appID, endpointID, url string) error {
	service, code := For(url)
	if code == "" {
		return nil
	}

	slog.InfoContext(ctx, "applying chat transformer to webhook endpoint", "service", service, "appID", appID, "endpointID", endpointID)
	return client.Endpoint.PatchTransformation(ctx, appID, endpointID, models.EndpointTransformationPatch{
		Code:    utils.NewNullable(code),
		Enabled: new(true),
	})
}

// Disable turns the endpoint's transformation off, so it receives the event
// as published again. The body is exactly {"enabled":false}: the old code
// stays on the disabled transformation, which is harmless, since Apply
// replaces it the next time the endpoint is a chat service's.
func Disable(ctx context.Context, client *svix.Svix, appID, endpointID string) error {
	slog.InfoContext(ctx, "disabling chat transformer of webhook endpoint", "appID", appID, "endpointID", endpointID)
	return client.Endpoint.PatchTransformation(ctx, appID, endpointID, models.EndpointTransformationPatch{
		Enabled: new(false),
	})
}
