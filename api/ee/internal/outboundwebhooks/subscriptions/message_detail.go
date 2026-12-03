package subscriptions

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

const (
	detailCode        = "GetWebhookMessage."
	maxDetailAttempts = 50 // Existing provider lookup limit.
	maxDetailPayload  = 256 * 1024
	maxDetailText     = 256 * 1024 // Total across this endpoint's response bodies.
)

var (
	ErrWebhookGone        = errors.New("scoped delivery endpoint not found")
	ErrMessageGone        = errors.New("scoped delivery message not found")
	ErrNotDeliveredToHook = errors.New("message not delivered to this endpoint")
	ErrProviderBusy       = errors.New("webhook provider confirmed rate limiting")
)

// DeliveryDetails reads one endpoint's delivery from its bound organization
// application, never using a caller credential. A plain message lookup is
// insufficient: the provider must prove an attempt or an endpoint destination
// for this exact message. An expired body is nil, not a missing delivery.
// Bound the read at the source, order the attempts newest first, and use
// typed errors for definite outcomes, not absence inferred from error text.
type DeliveryDetails interface {
	ReadDeliveryDetail(context.Context, uuid.UUID, string, string) (ScopedDetail, error)
}

type ScopedDetail struct {
	Organization uuid.UUID
	// A successful lookup proves the request alias resolves to this owned
	// canonical EndpointID. Project only the public fields in deliveryDetail.
	RequestedEndpoint, EndpointID, MessageID string
	EventID, EventType, ChatService          string
	Timestamp                                *time.Time
	Payload                                  json.RawMessage // Nil when expired.
	Attempts                                 []DeliveryAttempt
}

type DeliveryAttempt struct {
	EndpointID         string    `json:"-"`
	MessageID          string    `json:"-"`
	ID                 string    `json:"id"`
	Timestamp          time.Time `json:"timestamp"`
	Status             string    `json:"status"`
	ResponseStatusCode int       `json:"responseStatusCode,omitempty"`
	Response           string    `json:"response,omitempty"`
	ResponseDurationMs int64     `json:"responseDurationMs,omitempty"`
	TriggerType        string    `json:"triggerType"`
}

type deliveryDetail struct {
	MessageID        string            `json:"messageId"`
	EventID          string            `json:"eventId,omitempty"`
	EventType        string            `json:"eventType,omitempty"`
	Timestamp        *time.Time        `json:"timestamp,omitempty"`
	PayloadAvailable bool              `json:"payloadAvailable"`
	Payload          json.RawMessage   `json:"payload"`
	ChatService      string            `json:"chatService,omitempty"`
	Attempts         []DeliveryAttempt `json:"attempts"`
}

// RegisterDeliveryDetail remains unmounted during the Cloud preview. It must
// run only on the authenticated tenant group and alongside the compatible
// management surface, not advertise that the latter is available by itself.
func RegisterDeliveryDetail(tenant fiber.Router, grant DiscoveryGrant, reader DeliveryDetails) {
	tenant.Get("/webhooks/:webhookId/messages/:messageId", discoveredRead(grant, reader != nil, func(c fiber.Ctx, ctx context.Context, org uuid.UUID) error {
		endpoint, message := c.Params("webhookId"), c.Params("messageId")
		if !endpointID.MatchString(endpoint) {
			return apierrors.Validation(detailCode+"InvalidWebhookID", "webhookId must be a webhook id, such as ep_2abc")
		}
		if !strings.HasPrefix(message, "msg_") || !endpointID.MatchString(message) {
			return apierrors.Validation(detailCode+"InvalidMessageID", "messageId must be a message id, such as msg_2xyz")
		}
		got, err := reader.ReadDeliveryDetail(targetContext{ctx}, org, endpoint, message)
		if ctx.Err() != nil {
			return detailLookupFailed()
		}
		switch {
		case errors.Is(err, ErrWebhookGone):
			return apierrors.NotFound(detailCode+"WebhookNotFound", "webhook not found")
		case errors.Is(err, ErrMessageGone):
			return apierrors.NotFound(detailCode+"MessageNotFound", "message not found")
		case errors.Is(err, ErrNotDeliveredToHook):
			return apierrors.NotFound(detailCode+"NotDelivered", "this message was not delivered to this webhook")
		case errors.Is(err, ErrProviderBusy):
			return apierrors.Unavailable(detailCode+"Unavailable", "the webhook service is busy; try again shortly")
		case err != nil:
			return detailLookupFailed()
		}
		out, ok := projectDeliveryDetail(org, endpoint, message, got)
		if !ok {
			return detailLookupFailed()
		}
		return c.JSON(out)
	}))
}

func projectDeliveryDetail(org uuid.UUID, endpoint, message string, d ScopedDetail) (deliveryDetail, bool) {
	if d.Organization != org || d.RequestedEndpoint != endpoint || !endpointID.MatchString(d.EndpointID) || d.MessageID != message ||
		len(d.EventID) > 255 || len(d.EventType) > 255 || len(d.Attempts) > maxDetailAttempts {
		return deliveryDetail{}, false
	}
	switch d.ChatService {
	case "", "Slack", "Google Chat":
	default:
		return deliveryDetail{}, false
	}
	if d.Payload != nil {
		if len(d.Payload) > maxDetailPayload {
			return deliveryDetail{}, false
		}
		body := bytes.TrimSpace(d.Payload)
		if len(body) == 0 || body[0] != '{' || !json.Valid(d.Payload) {
			return deliveryDetail{}, false
		}
	}
	out := deliveryDetail{MessageID: message, EventID: d.EventID, EventType: d.EventType, ChatService: d.ChatService,
		PayloadAvailable: d.Payload != nil, Payload: d.Payload, Attempts: make([]DeliveryAttempt, 0, len(d.Attempts))}
	if d.Timestamp != nil {
		utc := d.Timestamp.UTC()
		if utc.Year() < 0 || utc.Year() > 9999 {
			return deliveryDetail{}, false
		}
		out.Timestamp = &utc
	}
	remaining := maxDetailText
	for _, attempt := range d.Attempts {
		if attempt.EndpointID != d.EndpointID || attempt.MessageID != message || !endpointID.MatchString(attempt.ID) ||
			attempt.Timestamp.IsZero() || len(attempt.Response) > remaining ||
			attempt.ResponseDurationMs < 0 || (attempt.ResponseStatusCode != 0 && (attempt.ResponseStatusCode < 100 || attempt.ResponseStatusCode > 599)) {
			return deliveryDetail{}, false
		}
		switch attempt.Status {
		case "success", "pending", "fail", "sending":
		default:
			return deliveryDetail{}, false
		}
		if attempt.TriggerType != "scheduled" && attempt.TriggerType != "manual" {
			return deliveryDetail{}, false
		}
		attempt.Timestamp = attempt.Timestamp.UTC()
		if attempt.Timestamp.Year() < 0 || attempt.Timestamp.Year() > 9999 {
			return deliveryDetail{}, false
		}
		remaining -= len(attempt.Response)
		out.Attempts = append(out.Attempts, attempt)
	}
	return out, true
}

func detailLookupFailed() error {
	return apierrors.Internal(detailCode+"LookupFailed", "failed to look up the webhook delivery")
}
