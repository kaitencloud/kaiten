package getwebhookmessages

import (
	"context"
	"log/slog"
	"strconv"
	"time"

	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	svix "github.com/svix/svix-webhooks/go"

	svixhelper "github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/svix"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/schema"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
)

const (
	// defaultLimit and maxLimit bound how many messages one answer holds: the
	// most recent ones, from the last 90 days Svix lists by default. There is
	// no cursor; hasMore says older ones exist.
	defaultLimit uint64 = 50
	maxLimit     uint64 = 100

	// attemptsPageSize and maxAttemptPages bound the attempts read to join to
	// the messages: at most five Svix calls, after which the oldest messages
	// go without an attempt count rather than with a wrong one.
	attemptsPageSize uint64 = 100
)

const maxAttemptPages = 5

// Query is the request's query string, as sent.
type Query struct {
	// Limit is how many messages to answer, 1 to 100; 50 when empty.
	Limit string
	// WithAttempts is "true" or "false"; true when empty. False saves the
	// attempt listing, for a caller that needs only statuses.
	WithAttempts string
}

type Handler struct {
	svixClient *svix.Svix
}

func NewHandler(svixClient *svix.Svix) *Handler {
	return &Handler{svixClient: svixClient}
}

// Handle answers the most recent messages delivered to one webhook endpoint,
// one entry per message, newest first, with the status Svix reports for that
// endpoint -- not an attempt's, so a delivery that failed and awaits a retry
// reads pending with its nextAttempt, not fail -- and counts over them.
//
// Svix lists messages without their attempts; with withAttempts, the
// endpoint's recent attempts are read too and joined by message, and a
// message gets its attempt count and last attempt only when every attempt at
// it was read (see join).
func (h *Handler) Handle(ctx context.Context, webhookID string, query Query) (*schema.WebhookMessagesResponse, error) {
	if !schema.ValidSvixID(webhookID) {
		return nil, kaitenerrors.Validation("GetWebhookMessages.InvalidWebhookID", "webhookId must be a webhook id, such as ep_2abc")
	}
	limit, ok := parseLimit(query.Limit)
	if !ok {
		return nil, kaitenerrors.Validation("GetWebhookMessages.InvalidLimit", "limit must be a whole number from 1 to 100")
	}
	withAttempts, ok := parseWithAttempts(query.WithAttempts)
	if !ok {
		return nil, kaitenerrors.Validation("GetWebhookMessages.InvalidWithAttempts", "withAttempts must be true or false")
	}

	p, ok := principal.FromContext(ctx)
	if !ok {
		return nil, kaitenerrors.Unauthorized("GetWebhookMessages.MissingPrincipal", "no authenticated caller in context")
	}

	appID := externalid.DeriveOrganizationID(p.ExternalOrganizationID).String()

	endpoint, err := h.svixClient.Endpoint.Get(ctx, appID, webhookID)
	if err != nil {
		return nil, h.failure(ctx, err, "failed to get endpoint from Svix", appID, webhookID)
	}

	page, err := h.svixClient.MessageAttempt.ListAttemptedMessages(ctx, appID, webhookID, &svix.MessageAttemptListAttemptedMessagesOptions{
		Limit: &limit,
		// The payloads are not needed, and customer data must not travel
		// for nothing. Whether Svix includes them by default is not
		// documented, so this says no.
		WithContent: new(false),
	})
	if err != nil {
		return nil, h.failure(ctx, err, "failed to list the endpoint's messages from Svix", appID, webhookID)
	}

	var window *attemptWindow
	if withAttempts && len(page.Data) > 0 {
		oldest := page.Data[len(page.Data)-1].Timestamp
		window, err = h.readAttempts(ctx, appID, webhookID, oldest)
		if err != nil {
			return nil, h.failure(ctx, err, "failed to list the endpoint's attempts from Svix", appID, webhookID)
		}
	}

	messages := join(page.Data, window)
	return &schema.WebhookMessagesResponse{
		Webhook: schema.WebhookRef{
			ID:        endpoint.Id,
			URL:       endpoint.Url,
			CreatedAt: endpoint.CreatedAt.UTC(),
			UpdatedAt: endpoint.UpdatedAt.UTC(),
		},
		Messages: messages,
		Summary:  summarize(messages),
		HasMore:  !page.Done,
	}, nil
}

// readAttempts reads the endpoint's attempts, newest first, until the listing
// ends, reaches back past the oldest message of the page (created at oldest),
// or maxAttemptPages pages were read.
func (h *Handler) readAttempts(ctx context.Context, appID, webhookID string, oldest time.Time) (*attemptWindow, error) {
	window := &attemptWindow{}
	var iterator *string
	for range maxAttemptPages {
		page, err := h.svixClient.MessageAttempt.ListByEndpoint(ctx, appID, webhookID, &svix.MessageAttemptListByEndpointOptions{
			Limit:    new(attemptsPageSize),
			Iterator: iterator,
		})
		if err != nil {
			return nil, err
		}
		window.attempts = append(window.attempts, page.Data...)
		if page.Done {
			window.done = true
			break
		}
		if window.covers(oldest) || page.Iterator == nil {
			break
		}
		iterator = page.Iterator
	}
	return window, nil
}

// failure classifies a failed Svix call by the status Svix answered, never
// by the error text: a 404 is the endpoint gone, a 429 the shared Svix key
// over its rate (a 503 worth retrying, not the caller's 429), anything else a
// lookup that failed. The cause of the last two is logged and withheld from
// the caller.
func (h *Handler) failure(ctx context.Context, err error, msg, appID, webhookID string) error {
	if svixhelper.IsNotFoundStatus(err) {
		return kaitenerrors.NotFound("GetWebhookMessages.WebhookNotFound", "webhook not found")
	}
	slog.ErrorContext(ctx, msg, "error", err, "svixResponse", svixhelper.ResponseBody(err), "appID", appID, "webhookID", webhookID)
	if svixhelper.IsRateLimited(err) {
		return kaitenerrors.Wrap(err, kaitenerrors.KindUnavailable, "GetWebhookMessages.Unavailable", "the webhook service is busy; try again shortly")
	}
	return kaitenerrors.Wrap(err, kaitenerrors.KindInternal, "GetWebhookMessages.LookupFailed", "failed to look up the webhook's deliveries")
}

// parseLimit reads limit, 1 to maxLimit, defaultLimit when empty. It parses
// straight to the uint64 Svix takes, so no signed conversion is needed.
func parseLimit(raw string) (uint64, bool) {
	if raw == "" {
		return defaultLimit, true
	}
	limit, err := strconv.ParseUint(raw, 10, 64)
	if err != nil || limit < 1 || limit > maxLimit {
		return 0, false
	}
	return limit, true
}

// parseWithAttempts reads withAttempts, exactly "true" or "false", true when
// empty.
func parseWithAttempts(raw string) (bool, bool) {
	switch raw {
	case "", "true":
		return true, true
	case "false":
		return false, true
	}
	return false, false
}
