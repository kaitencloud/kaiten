// Package delivery consumes kaiten's outbox/CDC event feed over Dapr
// pub/sub and forwards each event to Svix for webhook delivery to a
// customer's own endpoint(s) -- ported from kaiten's former standalone
// webhooks/ worker, now a module on the shared server instead of its own
// process + Dapr sidecar.
//
// Implements the Dapr HTTP pub/sub contract by hand (POST <route>, JSON
// {"status": "SUCCESS"|"RETRY"|"DROP"} body, always HTTP 200), same as
// kaiten's own audittrail subscriber -- see register.go and
// github.com/kaitencloud/kaiten/api/pkg/subscribers for the GET
// /dapr/subscribe side of this.
//
// Each event is counted against the organization's licence on the KbK before it is
// sent. Usage over the monthly allowance is recorded, never enforced: the event is
// sent and Core keeps the overuse in its audit trail. Only an organization whose
// licence grants no webhook events has its events dropped -- see Quota.
package delivery

import (
	"context"
	"errors"
	"log/slog"
	"net/http"

	"github.com/gofiber/fiber/v3"
	"github.com/kaitencloud/kaiten/api/pkg/debezium"
	svix "github.com/svix/svix-webhooks/go"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/inbox"
)

const (
	PubsubName = "rabbitmq-pubsub"
	Topic      = "kaiten.events"
	Route      = "/webhook-delivery/events" // relative to the /dapr group

	// inboxSource identifies this consumer's pipeline in the shared
	// inbox_events dedup key, distinct from any other consumer of the same
	// "kaiten.events" CDC topic.
	inboxSource = "debezium:outbox_events:webhook-delivery"
)

// eventInbox is the dedup record this handler needs from the shared inbox
// store; *inbox.Store is the only implementation.
type eventInbox interface {
	AlreadyProcessed(ctx context.Context, message inbox.Message) (bool, error)
	MarkProcessed(ctx context.Context, message inbox.Message) (bool, error)
}

type Handler struct {
	svixClient *svix.Svix
	inbox      eventInbox
	quota      Quota
}

// NewHandler builds a delivery handler. inboxStore is taken as the eventInbox
// interface rather than the concrete *inbox.Store the server passes: the
// ordering this handler is responsible for -- deliver first, record second --
// is only observable through that seam, so a test has to be able to supply its
// own. See handler_test.go. quota counts each event against the organization's
// licence; see Quota.
func NewHandler(svixClient *svix.Svix, inboxStore eventInbox, quota Quota) *Handler {
	return &Handler{svixClient: svixClient, inbox: inboxStore, quota: quota}
}

// Handle is a Fiber handler for the Dapr pub/sub route.
// Returns 200+SUCCESS, 200+RETRY (transient Svix error), or 200+DROP (parse
// error, or a Svix rejection that can never succeed).
func (h *Handler) Handle(c fiber.Ctx) error {
	ctx := c.Context()

	// The request span is the delivery's only span here. It names the broker hop
	// the trace crossed, and links the span that published to RabbitMQ, which
	// sits in a trace of its own (see debezium.PublishLink).
	span := trace.SpanFromContext(ctx)
	span.SetAttributes(
		attribute.String("messaging.system", "rabbitmq"),
		attribute.String("messaging.operation.type", "process"),
		attribute.String("messaging.destination.name", Topic),
	)
	if link, ok := debezium.PublishLink(func(name string) string { return c.Get(name) }, Topic); ok {
		span.AddLink(link)
	}

	// Acknowledged, not dropped: it is expected traffic, once a minute from every
	// Debezium, and Dapr logs a warning for each Drop it is answered -- about 30
	// an hour per pod on prod before this, the noisiest line those clusters wrote.
	// kaiten's own CDC handler does the same (api/internal/kaiten/events.go).
	if debezium.IsHeartbeat(c.Body()) {
		return c.JSON(fiber.Map{"status": "SUCCESS"})
	}

	event, err := debezium.Parse(c.Body())
	if err != nil {
		slog.ErrorContext(ctx, "failed to parse CDC event", "error", err)
		return c.JSON(fiber.Map{"status": "DROP"})
	}
	span.SetAttributes(attribute.String("messaging.message.id", event.ID))

	if event.ID == "" {
		// Empty envelope -- can occur on table CREATE events from CDC; drop silently.
		return c.JSON(fiber.Map{"status": "DROP"})
	}

	var payload map[string]any
	if err := event.ParseData(&payload); err != nil {
		slog.ErrorContext(ctx, "failed to parse event data", "event_id", event.ID, "error", err)
		return c.JSON(fiber.Map{"status": "DROP"})
	}

	message := inbox.Message{
		OrganizationID: event.OrganizationID,
		Source:         inboxSource,
		MessageID:      event.ID,
	}

	alreadyDelivered, err := h.inbox.AlreadyProcessed(ctx, message)
	if err != nil {
		slog.ErrorContext(ctx, "failed to read inbox dedup", "event_id", event.ID, "error", err)
		return c.JSON(fiber.Map{"status": "RETRY"})
	}
	if alreadyDelivered {
		slog.InfoContext(ctx, "duplicate CDC event, skipping", "event_id", event.ID, "event_type", event.EventType)
		return c.JSON(fiber.Map{"status": "SUCCESS"})
	}

	messagePayload := map[string]any{
		"name": event.EventName,
		"type": event.EventType,
		"data": payload,
	}

	if len(event.Headers) > 0 {
		var headers map[string]any
		if err := debezium.UnmarshalHeaders(event.Headers, &headers); err == nil && len(headers) > 0 {
			messagePayload["headers"] = headers
		}
	}

	// Counted before the send, and given back if a counted send does not happen. A
	// licence granting no events is recorded and dropped -- it will say the same on
	// every redelivery -- and an unanswered KbK is retried, with nothing sent either
	// way. Over the allowance is sent: see consume. The meter's own events are sent
	// and never counted: see countsItself.
	spend := uncounted
	if !countsItself(event.EventType, payload) {
		spend = consume(ctx, h.quota, event.OrganizationID)
	}
	switch spend {
	case refused:
		h.markProcessed(ctx, message)
		return c.JSON(fiber.Map{"status": "DROP"})
	case unverified:
		return c.JSON(fiber.Map{"status": "RETRY"})
	case spent, overused, uncounted:
	}

	eventID := event.ID
	_, err = h.svixClient.Message.Create(ctx, event.OrganizationID, svix.MessageIn{
		EventId:   &eventID,
		EventType: event.EventType,
		Payload:   messagePayload,
	}, nil)
	if err != nil {
		slog.ErrorContext(ctx, "failed to send event to Svix",
			"event_id", event.ID, "event_type", event.EventType, "organization_id", event.OrganizationID, "error", err)

		// Not sent, so not spent: a retry consumes it again, a drop never will. An
		// overused or uncounted event was never counted, so there is nothing to give
		// back.
		if spend == spent {
			release(ctx, h.quota, event.OrganizationID)
		}

		if isTransientSvixError(err) {
			// Deliberately left unrecorded: the redelivery must retry the
			// send, not read a "processed" row and skip it as a duplicate.
			return c.JSON(fiber.Map{"status": "RETRY"})
		}

		// A rejection Svix will keep rejecting: record the event and drop it,
		// rather than hand Dapr a message that can only fail the same way on
		// every redelivery.
		h.markProcessed(ctx, message)
		return c.JSON(fiber.Map{"status": "DROP"})
	}

	slog.InfoContext(ctx, "event sent to Svix",
		"event_id", event.ID, "event_type", event.EventType, "organization_id", event.OrganizationID)

	h.markProcessed(ctx, message)

	return c.JSON(fiber.Map{"status": "SUCCESS"})
}

// markProcessed records the event in the inbox, after the Svix call rather
// than before it. A failure to record is logged and no more: the message is
// already at Svix, which dedups a redelivery on the EventId sent with it, so
// a missing inbox row costs an extra API call at worst -- while a missing
// Svix message costs the customer their webhook. The redelivery that extra call
// comes from is counted against the licence again: one event too many on the month,
// against a webhook lost.
func (h *Handler) markProcessed(ctx context.Context, message inbox.Message) {
	if _, err := h.inbox.MarkProcessed(ctx, message); err != nil {
		slog.ErrorContext(ctx, "failed to record inbox dedup", "event_id", message.MessageID, "error", err)
	}
}

// isTransientSvixError reports whether a failed Svix call is worth retrying.
// Rate limits, request timeouts and server errors are transient, every other
// rejection is permanent. An error carrying no HTTP status is a transport
// failure, which is transient by definition.
func isTransientSvixError(err error) bool {
	var svixErr *svix.Error
	if !errors.As(err, &svixErr) {
		return true
	}

	status := svixErr.Status()
	return status == http.StatusTooManyRequests ||
		status == http.StatusRequestTimeout ||
		status >= http.StatusInternalServerError
}
