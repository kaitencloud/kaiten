package subscriptions

import (
	"context"
	"errors"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

const messagesCode = "GetWebhookMessages."

// EndpointMessages never requests event payloads or endpoint response bodies.
// The provider resolves the requested alias inside the tenant's own app,
// lists newest-first deliveries to that endpoint (not global messages), and
// joins complete attempt windows only. Bound its source reads as in the split
// implementation (five pages, 100 attempts/page); unknown is not count zero.
type EndpointMessages interface {
	ReadEndpointMessages(ctx context.Context, org uuid.UUID, endpoint string, query MessageListQuery) (BoundMessagePage, error)
}

type MessageListQuery struct {
	Limit        int
	WithAttempts bool
}

type BoundMessagePage struct {
	Organization      uuid.UUID
	RequestedEndpoint string
	Endpoint          MessageListEndpoint
	Messages          []EndpointMessage
	HasMore           bool
}

type MessageListEndpoint struct {
	ID        string    `json:"id"`
	URL       string    `json:"url"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type EndpointMessage struct {
	EndpointID   string         `json:"-"`
	MessageID    string         `json:"messageId"`
	EventID      string         `json:"eventId,omitempty"`
	EventType    string         `json:"eventType"`
	Timestamp    time.Time      `json:"timestamp"`
	Status       string         `json:"status"`
	NextAttempt  *time.Time     `json:"nextAttempt,omitempty"`
	AttemptCount *int           `json:"attemptCount,omitempty"` // Nil unless the reader proved completeness.
	LastAttempt  *ListedAttempt `json:"lastAttempt,omitempty"`
}

// ListedAttempt deliberately cannot contain response text or event data.
type ListedAttempt struct {
	EndpointID         string    `json:"-"`
	MessageID          string    `json:"-"`
	ID                 string    `json:"id"`
	Timestamp          time.Time `json:"timestamp"`
	Status             string    `json:"status"`
	ResponseStatusCode int       `json:"responseStatusCode,omitempty"`
	ResponseDurationMs int64     `json:"responseDurationMs,omitempty"`
	TriggerType        string    `json:"triggerType"`
}

type endpointMessages struct {
	Webhook  MessageListEndpoint `json:"webhook"`
	Messages []EndpointMessage   `json:"messages"`
	Summary  messageSummary      `json:"summary"`
	HasMore  bool                `json:"hasMore"`
}

type messageSummary struct {
	Total     int `json:"total"`
	Delivered int `json:"delivered"`
	Failed    int `json:"failed"`
	Pending   int `json:"pending"`
}

// RegisterEndpointMessages is an unmounted candidate for the legacy list
// route. Do not advertise it without the rest of the management surface.
func RegisterEndpointMessages(tenant fiber.Router, grant DiscoveryGrant, reader EndpointMessages) {
	tenant.Get("/webhooks/:webhookId/messages", discoveredRead(grant, reader != nil, func(c fiber.Ctx, ctx context.Context, org uuid.UUID) error {
		endpoint := c.Params("webhookId")
		if !endpointID.MatchString(endpoint) {
			return apierrors.Validation(messagesCode+"InvalidWebhookID", "webhookId must be a webhook id, such as ep_2abc")
		}
		query := MessageListQuery{Limit: 50, WithAttempts: true}
		if raw := c.Query("limit"); raw != "" {
			limit, err := strconv.ParseUint(raw, 10, 64)
			if err != nil || limit < 1 || limit > 100 {
				return apierrors.Validation(messagesCode+"InvalidLimit", "limit must be a whole number from 1 to 100")
			}
			query.Limit = int(limit)
		}
		switch c.Query("withAttempts") {
		case "", "true":
		case "false":
			query.WithAttempts = false
		default:
			return apierrors.Validation(messagesCode+"InvalidWithAttempts", "withAttempts must be true or false")
		}
		page, err := reader.ReadEndpointMessages(targetContext{ctx}, org, endpoint, query)
		if ctx.Err() != nil {
			return messagesLookupFailed()
		}
		switch {
		case errors.Is(err, ErrWebhookGone):
			return apierrors.NotFound(messagesCode+"WebhookNotFound", "webhook not found")
		case errors.Is(err, ErrProviderBusy):
			return apierrors.Unavailable(messagesCode+"Unavailable", "the webhook service is busy; try again shortly")
		case err != nil:
			return messagesLookupFailed()
		}
		out, ok := projectEndpointMessages(org, endpoint, query, page)
		if !ok {
			return messagesLookupFailed()
		}
		return c.JSON(out)
	}))
}

func projectEndpointMessages(org uuid.UUID, endpoint string, query MessageListQuery, page BoundMessagePage) (endpointMessages, bool) {
	hook := page.Endpoint
	if page.Organization != org || page.RequestedEndpoint != endpoint || !endpointID.MatchString(hook.ID) ||
		len(page.Messages) > query.Limit || !validMessageTime(hook.CreatedAt) || !validMessageTime(hook.UpdatedAt) || !validWebhookURL(hook.URL) {
		return endpointMessages{}, false
	}
	hook.CreatedAt, hook.UpdatedAt = hook.CreatedAt.UTC(), hook.UpdatedAt.UTC()
	out := endpointMessages{Webhook: hook, Messages: make([]EndpointMessage, 0, len(page.Messages)), HasMore: page.HasMore}
	seen := make(map[string]struct{}, len(page.Messages))
	for _, m := range page.Messages {
		if m.EndpointID != hook.ID || !strings.HasPrefix(m.MessageID, "msg_") || !endpointID.MatchString(m.MessageID) ||
			!validMessageTime(m.Timestamp) || len(m.EventID) > 255 || len(m.EventType) > 255 {
			return endpointMessages{}, false
		}
		if _, exists := seen[m.MessageID]; exists || (len(out.Messages) != 0 && m.Timestamp.After(out.Messages[len(out.Messages)-1].Timestamp)) {
			return endpointMessages{}, false
		}
		seen[m.MessageID] = struct{}{}
		m.Timestamp = m.Timestamp.UTC()
		if m.NextAttempt != nil {
			if !validMessageTime(*m.NextAttempt) {
				return endpointMessages{}, false
			}
			next := m.NextAttempt.UTC()
			m.NextAttempt = &next
		}
		if !query.WithAttempts {
			m.AttemptCount, m.LastAttempt = nil, nil
		} else if !projectListedAttempts(&m) {
			return endpointMessages{}, false
		}
		switch m.Status {
		case "success":
			out.Summary.Delivered++
		case "fail":
			out.Summary.Failed++
		case "pending", "sending":
			out.Summary.Pending++
		default:
			return endpointMessages{}, false
		}
		out.Messages = append(out.Messages, m)
	}
	out.Summary.Total = len(out.Messages)
	return out, true
}

func projectListedAttempts(m *EndpointMessage) bool {
	if m.AttemptCount == nil {
		return m.LastAttempt == nil
	}
	count := *m.AttemptCount
	if count < 0 || count > 500 || (count == 0) != (m.LastAttempt == nil) {
		return false
	}
	m.AttemptCount = &count
	if m.LastAttempt == nil {
		return true
	}
	last := *m.LastAttempt
	if last.EndpointID != m.EndpointID || last.MessageID != m.MessageID || !endpointID.MatchString(last.ID) ||
		!validMessageTime(last.Timestamp) || last.ResponseDurationMs < 0 ||
		(last.ResponseStatusCode != 0 && (last.ResponseStatusCode < 100 || last.ResponseStatusCode > 599)) ||
		(last.TriggerType != "manual" && last.TriggerType != "scheduled") {
		return false
	}
	switch last.Status {
	case "success", "pending", "fail", "sending":
	default:
		return false
	}
	last.Timestamp = last.Timestamp.UTC()
	m.LastAttempt = &last
	return true
}

func validWebhookURL(raw string) bool {
	if len(raw) > 4096 {
		return false
	}
	address, err := url.Parse(raw)
	return err == nil && (address.Scheme == "http" || address.Scheme == "https") && address.Host != "" && address.User == nil
}

func validMessageTime(t time.Time) bool {
	return !t.IsZero() && t.UTC().Year() >= 0 && t.UTC().Year() <= 9999
}

func messagesLookupFailed() error {
	return apierrors.Internal(messagesCode+"LookupFailed", "failed to look up the webhook's deliveries")
}
