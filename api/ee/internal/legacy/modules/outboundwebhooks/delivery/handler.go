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
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/cdc"
	"github.com/kaitencloud/kaiten/api/pkg/debezium"
	svix "github.com/svix/svix-webhooks/go"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/entitlementcheck"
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
	// The usage decision is a different step from provider acceptance. Both
	// delivery roles must use this key with the same SaaS inbox database.
	overLimitSource = inboxSource + ":allowed-over-limit"
)

// eventInbox is the dedup record this handler needs from the shared inbox
// store; *inbox.Store is the only implementation.
type eventInbox interface {
	AlreadyProcessed(ctx context.Context, message inbox.Message) (bool, error)
	MarkProcessed(ctx context.Context, message inbox.Message) (bool, error)
}

type keyedInbox interface {
	eventInbox
	Checkpoint(context.Context, inbox.Message, func() bool) (bool, error)
}

// IdempotentQuota charges one logical outbox event across delivery attempts.
type IdempotentQuota interface {
	Quota
	ConsumeWebhookEvent(ctx context.Context, organizationID, eventID string) error
	GrantedForReplay(ctx context.Context, organizationID, entitlementSlug string) (bool, error)
}

type Handler struct {
	svixClient *svix.Svix
	inbox      eventInbox
	quota      Quota
	eventQuota IdempotentQuota
	checkpoint func(context.Context, inbox.Message, func() bool) (bool, error)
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

// NewIdempotentHandler uses the same event keys in the dispatcher and the
// hardened split subscriber. Failed sends remain pending for reconciliation.
func NewIdempotentHandler(svixClient *svix.Svix, inboxStore keyedInbox, quota IdempotentQuota) *Handler {
	return &Handler{svixClient: svixClient, inbox: inboxStore, quota: quota, eventQuota: quota, checkpoint: inboxStore.Checkpoint}
}

// Handle is a Fiber handler for the Dapr pub/sub route.
// All decisions use HTTP 200: SUCCESS, RETRY for unresolved work, or DROP
// for invalid input and known terminal cases. Keyed billing does not treat
// an unverified provider response as a terminal result.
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

	if h.eventQuota != nil {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, 5*time.Second)
		defer cancel()
	}
	return c.JSON(fiber.Map{"status": h.deliver(ctx, event, h.eventQuota != nil)})
}

var _ cdc.Consumer = (*Handler)(nil)

// Name is the stable Core dispatcher inbox identity. The SaaS inbox keeps its
// original key so neither a transport switch nor rollback sends an old event again.
func (*Handler) Name() string { return "webhook-delivery" }

// Wants preserves the standalone consumer's event coverage. Envelope and
// organization validation happen at the Core transport, before dispatch.
func (*Handler) Wants(debezium.Event) bool { return true }

func (h *Handler) Consume(ctx context.Context, event debezium.Event) error {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if h.deliver(ctx, event, true) == cdc.Retry {
		return errors.New("webhook delivery needs redelivery")
	}
	return nil
}

// deliver uses the dedicated SaaS inbox explicitly. The Core dispatcher records
// its own completion; its transaction is not a transaction over SaaS or Svix.
func (h *Handler) deliver(ctx context.Context, event debezium.Event, requireReceipt bool) cdc.Decision {
	var payload map[string]any
	if err := event.ParseData(&payload); err != nil {
		slog.ErrorContext(ctx, "failed to parse event data", "event_id", event.ID, "error", err)
		return cdc.Drop
	}

	message := inbox.Message{
		OrganizationID: event.OrganizationID,
		Source:         inboxSource,
		MessageID:      event.ID,
	}

	alreadyDelivered, err := h.inbox.AlreadyProcessed(ctx, message)
	if err != nil {
		slog.ErrorContext(ctx, "failed to read inbox dedup", "event_id", event.ID, "error", err)
		return cdc.Retry
	}
	if alreadyDelivered {
		slog.InfoContext(ctx, "duplicate CDC event, skipping", "event_id", event.ID, "event_type", event.EventType)
		return cdc.Success
	}

	if h.eventQuota != nil {
		// Bound retries by the original event timestamp, not the last
		// delivery. Svix retains successful request keys for up to 12h.
		age := time.Since(event.OccurredAt)
		if event.OccurredAt.IsZero() || age < 0 || age >= 12*time.Hour {
			slog.ErrorContext(ctx, "webhook event is outside the automatic replay window", "event_id", event.ID, "organization_id", event.OrganizationID)
			return cdc.Retry
		}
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
	// way. Over the allowance is sent: see classifySpend. The meter's own events are sent
	// and never counted: see countsItself.
	spend := uncounted
	if !countsItself(event.EventType, payload) {
		spend = h.checkUsage(ctx, message)
	}
	switch spend {
	case refused:
		return h.finish(ctx, message, cdc.Drop, requireReceipt)
	case unverified:
		return cdc.Retry
	case spent, overused, uncounted:
	}

	eventID := event.ID
	var options *svix.MessageCreateOptions
	if h.eventQuota != nil {
		key := entitlementcheck.WebhookEventKey("send", event.OrganizationID, eventID)
		options = &svix.MessageCreateOptions{IdempotencyKey: &key}
	}
	_, err = h.svixClient.Message.Create(ctx, event.OrganizationID, svix.MessageIn{
		EventId:   &eventID,
		EventType: event.EventType,
		Payload:   messagePayload,
	}, options)
	if err != nil && h.eventQuota != nil {
		if h.confirmExistingMessage(ctx, event, err) {
			return h.finish(ctx, message, cdc.Success, requireReceipt)
		}
		// Reuse the debit on retry. A later rejection can follow a send
		// whose response was lost, so do not infer that a refund is owed.
		// The transport must retain exhausted events for reconciliation.
		slog.ErrorContext(ctx, "idempotent webhook delivery remains unresolved", "event_id", event.ID, "organization_id", event.OrganizationID, "error", err)
		return cdc.Retry
	}
	if err != nil {
		slog.ErrorContext(ctx, "failed to send event to Svix",
			"event_id", event.ID, "event_type", event.EventType, "organization_id", event.OrganizationID, "error", err)

		// Not sent, so not spent: a retry consumes it again, a drop never will. An
		// overused or uncounted event was never counted, so there is nothing to give
		// back.
		if requireReceipt && unknownSvixOutcome(err) {
			slog.ErrorContext(ctx, "CDC webhook provider acceptance is unknown", "event_id", event.ID, "organization_id", event.OrganizationID)
		}
		if spend == spent {
			cleanup, cancel := completionContext(ctx, requireReceipt)
			release(cleanup, h.quota, event.OrganizationID)
			cancel()
		}

		if isTransientSvixError(err) {
			// Deliberately left unrecorded: the redelivery must retry the
			// send, not read a "processed" row and skip it as a duplicate.
			return cdc.Retry
		}

		// A rejection Svix will keep rejecting: record the event and drop it,
		// rather than hand Dapr a message that can only fail the same way on
		// every redelivery.
		return h.finish(ctx, message, cdc.Drop, requireReceipt)
	}

	slog.InfoContext(ctx, "event sent to Svix",
		"event_id", event.ID, "event_type", event.EventType, "organization_id", event.OrganizationID)

	return h.finish(ctx, message, cdc.Success, requireReceipt)
}

// checkUsage freezes an allowed-over-limit result before contacting Svix.
// The usage authority keeps an accepted keyed count, but does not keep the
// key on a threshold refusal. A fresh attempt must not turn a previously
// permitted over-limit send into a count in a later usage window.
func (h *Handler) checkUsage(ctx context.Context, message inbox.Message) spend {
	if h.eventQuota == nil {
		err := h.quota.Consume(ctx, message.OrganizationID, EntitlementSlug)
		return classifySpend(ctx, h.quota.Granted, message.OrganizationID, err)
	}

	step := message
	step.Source = overLimitSource
	decision := unverified
	remembered, err := h.checkpoint(ctx, step, func() bool {
		err := h.eventQuota.ConsumeWebhookEvent(ctx, message.OrganizationID, message.MessageID)
		decision = classifySpend(ctx, h.eventQuota.GrantedForReplay, message.OrganizationID, err)
		return decision == overused
	})
	if err != nil {
		slog.ErrorContext(ctx, "could not preserve webhook usage decision", "event_id", message.MessageID, "organization_id", message.OrganizationID, "error", err)
		return unverified
	}
	if remembered {
		if decision != overused {
			// A saved usage decision is not a new grant. Do not retry the
			// provider call if eligibility was revoked or cannot be read.
			// Leave any earlier, unresolved send pending for reconciliation.
			granted, err := h.eventQuota.GrantedForReplay(ctx, message.OrganizationID, EntitlementSlug)
			if err != nil || !granted {
				slog.WarnContext(ctx, "cannot resume allowed-over-limit webhook: current grant not confirmed",
					"event_id", message.MessageID, "organization_id", message.OrganizationID, "error", err)
				return unverified
			}
		}
		return overused
	}
	return decision
}

// A conflict alone is not a receipt. Confirm the event at its original
// application without requesting the stored payload.
func (h *Handler) confirmExistingMessage(ctx context.Context, event debezium.Event, err error) bool {
	var providerErr *svix.Error
	if !errors.As(err, &providerErr) || providerErr.Status() != http.StatusConflict {
		return false
	}
	withContent := false
	message, err := h.svixClient.Message.Get(ctx, event.OrganizationID, event.ID, &svix.MessageGetOptions{WithContent: &withContent})
	return err == nil && message != nil && message.EventId != nil && *message.EventId == event.ID && message.EventType == event.EventType
}

// A timed-out provider call must not spend the time budget for recording a
// terminal decision or attempting the existing quota compensation. This
// bounded finalization cannot send another webhook.
func completionContext(ctx context.Context, required bool) (context.Context, context.CancelFunc) {
	if !required {
		return ctx, func() {}
	}
	return context.WithTimeout(context.WithoutCancel(ctx), time.Second)
}

func (h *Handler) finish(ctx context.Context, message inbox.Message, decision cdc.Decision, requireReceipt bool) cdc.Decision {
	cleanup, cancel := completionContext(ctx, requireReceipt)
	defer cancel()
	if _, err := h.inbox.MarkProcessed(cleanup, message); err != nil {
		slog.ErrorContext(ctx, "failed to record inbox dedup", "event_id", message.MessageID, "error", err)
		if requireReceipt {
			// Do not commit Core's mark while split rollback cannot see the
			// SaaS result. A retry keeps the same Svix EventId and, in
			// idempotent mode, the same debit key.
			return cdc.Retry
		}
	}
	return decision
}

// A lost response or server-side error does not prove the message was rejected.
func unknownSvixOutcome(err error) bool {
	var svixErr *svix.Error
	return !errors.As(err, &svixErr) || svixErr.Status() == http.StatusRequestTimeout || svixErr.Status() >= http.StatusInternalServerError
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
