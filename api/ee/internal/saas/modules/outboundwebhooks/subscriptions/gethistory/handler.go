package gethistory

import (
	"context"
	"log/slog"

	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	svix "github.com/svix/svix-webhooks/go"
	"github.com/svix/svix-webhooks/go/models"
	"golang.org/x/sync/errgroup"

	svixhelper "github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/svix"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/outboundwebhooks/subscriptions/schema"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/platform/principal"
)

// attemptsPerEndpoint is how many delivery attempts the history holds for
// each endpoint: its most recent ones, as one Svix page, from the last 90 days
// Svix lists by default. The response has no cursor to ask for older attempts
// with, so that page is all of it. 50 is also what Svix returns when no limit
// is sent; it is written out so the bound is read here instead of inherited
// from a Svix default.
const attemptsPerEndpoint uint64 = 50

// attemptReaders is how many endpoints have their attempts read from Svix at
// the same time. Svix has no listing of an application's attempts, only of one
// endpoint's, so the history costs one request per endpoint: read one after
// the other, an organization with many endpoints waits for the sum of them.
// The bound keeps one history from spending the rate of the Svix key every
// organization shares.
const attemptReaders = 8

// unavailable is the answer to Svix answering 429 on any call the history
// makes. Every organization's calls go through one Svix key, so the rate
// exceeded is that key's, not the caller's: a 503 worth retrying, not a 429.
const unavailable = "the webhook service is busy; try again shortly"

func rateLimited(err error) error {
	return kaitenerrors.Wrap(err, kaitenerrors.KindUnavailable, "GetHistory.Unavailable", unavailable)
}

type Handler struct {
	svixClient *svix.Svix
}

func NewHandler(svixClient *svix.Svix) *Handler {
	return &Handler{svixClient: svixClient}
}

func (h *Handler) Handle(ctx context.Context) (*schema.WebhookHistoryResponse, error) {
	p, ok := principal.FromContext(ctx)
	if !ok {
		return nil, kaitenerrors.Unauthorized("GetHistory.MissingPrincipal", "no authenticated caller in context")
	}

	appID := externalid.DeriveOrganizationID(p.ExternalOrganizationID).String()

	// Every endpoint of the organization, not Svix's first page of them: an
	// endpoint left out here would have its deliveries missing from the
	// history with nothing to say so.
	endpoints, err := svixhelper.ListAllEndpoints(ctx, h.svixClient, appID)
	if err != nil {
		if svixhelper.IsRateLimited(err) {
			return nil, rateLimited(err)
		}
		// From the status, not the text: a transport error's text holds the
		// request URL, and with it the application id, which can contain
		// "404". Read as an application that does not exist, it would answer
		// an empty history for a Svix that could not be reached.
		if svixhelper.IsNotFoundStatus(err) {
			return &schema.WebhookHistoryResponse{History: []schema.WebhookHistoryEntry{}}, nil
		}
		return nil, err
	}

	// Build a cache of endpoint IDs to URLs.
	endpointURLs := make(map[string]string)
	for _, ep := range endpoints {
		endpointURLs[ep.Id] = ep.Url
	}

	attemptsByEndpoint, err := h.readAttempts(ctx, appID, endpoints)
	if err != nil {
		return nil, err
	}

	eventTypes := newEventTypeResolver(h.svixClient, appID)

	// Collect attempts from all endpoints, in the order Svix lists the
	// endpoints. Made, not declared, so an organization with endpoints and no
	// delivery answers [] rather than null.
	history := make([]schema.WebhookHistoryEntry, 0)
	for _, attempts := range attemptsByEndpoint {
		for _, attempt := range attempts {
			eventType, err := eventTypes.resolve(ctx, attempt)
			if err != nil {
				return nil, err
			}

			history = append(history, schema.WebhookHistoryEntry{
				Date:               attempt.Timestamp,
				HookID:             attempt.EndpointId,
				HookURL:            endpointURLs[attempt.EndpointId],
				EventType:          eventType,
				Status:             svixhelper.MapMessageStatus(attempt.Status),
				ResponseStatusCode: int(attempt.ResponseStatusCode),
				ResponseStatusText: attempt.Response,
				MessageID:          attempt.MsgId,
				AttemptID:          attempt.Id,
				ResponseDurationMs: attempt.ResponseDurationMs,
				TriggerType:        svixhelper.MapTriggerType(attempt.TriggerType),
			})
		}
	}

	return &schema.WebhookHistoryResponse{History: history}, nil
}

// readAttempts reads the most recent attempts of every endpoint, at most
// attemptReaders endpoints at a time, and returns them in the order of
// endpoints, whichever answer came first.
func (h *Handler) readAttempts(ctx context.Context, appID string, endpoints []models.EndpointOut) ([][]models.MessageAttemptOut, error) {
	attemptsByEndpoint := make([][]models.MessageAttemptOut, len(endpoints))

	readers, ctx := errgroup.WithContext(ctx)
	readers.SetLimit(attemptReaders)
	for i, ep := range endpoints {
		readers.Go(func() error {
			attempts, err := h.svixClient.MessageAttempt.ListByEndpoint(ctx, appID, ep.Id, &svix.MessageAttemptListByEndpointOptions{
				Limit: new(attemptsPerEndpoint),
				// Each attempt comes back carrying its message, and with it
				// the event type the entry reports. Svix leaves the payload
				// out whatever this flag says.
				WithMsg: new(true),
			})
			switch {
			case err == nil:
				attemptsByEndpoint[i] = attempts.Data
				return nil
			case ctx.Err() != nil:
				// The request is over, or another endpoint failed it: this
				// endpoint did not fail, it was not read.
				return ctx.Err()
			case svixhelper.IsRateLimited(err):
				// Svix over its rate fails the request: skipping the endpoint
				// would answer an incomplete history as if it were whole, and
				// a retry a moment later can answer all of it.
				return rateLimited(err)
			default:
				// Skip endpoints that fail (e.g. deleted in the meantime).
				slog.WarnContext(ctx, "failed to list delivery attempts from Svix, leaving the endpoint out of the history", "error", err, "appID", appID, "endpointID", ep.Id)
				return nil
			}
		})
	}
	if err := readers.Wait(); err != nil {
		return nil, err
	}
	return attemptsByEndpoint, nil
}

// eventTypeResolver finds the event type of the message each delivery attempt
// delivered, for one request.
//
// Svix Cloud returns the message on the attempt when the listing asks for it,
// so normally nothing is fetched here. An attempt that arrives without it (the
// open-source Svix server does not implement with_msg) has its message fetched
// by id, once per message however many attempts share it.
//
// When that fetch fails, so does the request, rather than answer 200 with
// entries that silently lack their event type: the console would show those
// with no event and leave them out of every event filter, with nothing to say
// why. The exception is a message Svix answers 404 for. There is no event type
// left to report, retrying cannot bring one back, and the attempt is still a
// delivery that happened, so its entry stays, with an empty event type.
type eventTypeResolver struct {
	svixClient *svix.Svix
	appID      string
	fetched    map[string]string // event type by message id
}

func newEventTypeResolver(svixClient *svix.Svix, appID string) *eventTypeResolver {
	return &eventTypeResolver{svixClient: svixClient, appID: appID, fetched: make(map[string]string)}
}

func (r *eventTypeResolver) resolve(ctx context.Context, attempt models.MessageAttemptOut) (string, error) {
	if attempt.Msg != nil {
		return attempt.Msg.EventType, nil
	}

	if eventType, ok := r.fetched[attempt.MsgId]; ok {
		return eventType, nil
	}

	var eventType string
	msg, err := r.svixClient.Message.Get(ctx, r.appID, attempt.MsgId, &svix.MessageGetOptions{WithContent: new(false)})
	switch {
	case err == nil:
		eventType = msg.EventType
	case svixhelper.IsNotFoundStatus(err):
		// From the status, not the text: a timeout's text holds the request
		// URL, and with it the application id, which can contain "404". Read
		// as a message that is gone, it would blank the event type without
		// failing the request.
		slog.WarnContext(ctx, "message of a webhook delivery is gone from Svix, reporting no event type", "appID", r.appID, "msgID", attempt.MsgId)
	case svixhelper.IsRateLimited(err):
		return "", rateLimited(err)
	default:
		slog.ErrorContext(ctx, "failed to get message from Svix", "error", err, "appID", r.appID, "msgID", attempt.MsgId)
		return "", kaitenerrors.Wrap(err, kaitenerrors.KindInternal, "GetHistory.EventTypeLookupFailed", "failed to look up the event type of a webhook delivery")
	}

	r.fetched[attempt.MsgId] = eventType
	return eventType, nil
}
