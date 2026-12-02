package subscriptions

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

const (
	maxHistoryEndpoints        = 32
	historyAttemptsPerEndpoint = 50 // Pinned split limit.
	maxHistoryText             = 256 * 1024
)

var (
	ErrNoHistoryApplication = errors.New("no bound application exists for this organization")
	ErrHistoryEventType     = errors.New("webhook history event type could not be verified")
)

// OrganizationHistory is a bounded, provider-scoped read for the owned app.
// Stop rather than return a partial success on unknown endpoint/metadata
// failures. Use ErrNoHistoryApplication only for confirmed absence of the app.
// Bound reads (including fallback event-type lookups), and refuse an endpoint
// inventory larger than the cap rather than silently truncate it. The driver
// may fetch legacy response text, never event bodies or credentials.
type OrganizationHistory interface {
	ReadOrganizationHistory(ctx context.Context, org uuid.UUID, maxEndpoints, attemptsPerEndpoint int) (BoundHistory, error)
}

type BoundHistory struct {
	Organization uuid.UUID
	Endpoints    []HistoryEndpoint
	Attempts     []HistoryAttempt
}

type HistoryEndpoint struct{ ID, URL string }

type HistoryAttempt struct {
	DeliveryAttempt
	EventType     string
	EventTypeGone bool // Only authoritative absence, not unavailable or not fetched.
}

type webhookHistory struct {
	History []webhookHistoryEntry `json:"history"`
}

type webhookHistoryEntry struct {
	Date               time.Time `json:"date"`
	HookID             string    `json:"hookId"`
	HookURL            string    `json:"hookUrl"`
	EventType          string    `json:"eventType"`
	Status             string    `json:"status"`
	ResponseStatusCode int       `json:"responseStatusCode,omitempty"`
	ResponseStatusText string    `json:"responseStatusText,omitempty"`
	MessageID          string    `json:"messageId,omitempty"`
	AttemptID          string    `json:"attemptId,omitempty"`
	ResponseDurationMs int64     `json:"responseDurationMs,omitempty"`
	TriggerType        string    `json:"triggerType,omitempty"`
}

// RegisterOrganizationHistory is unmounted. Register it before the generic
// endpoint detail route when composing the complete compatible surface.
func RegisterOrganizationHistory(tenant fiber.Router, grant DiscoveryGrant, reader OrganizationHistory) {
	tenant.Get("/webhooks/history", discoveredRead(grant, reader != nil, func(c fiber.Ctx, ctx context.Context, org uuid.UUID) error {
		page, err := reader.ReadOrganizationHistory(targetContext{ctx}, org, maxHistoryEndpoints, historyAttemptsPerEndpoint)
		if ctx.Err() != nil {
			return historyLookupFailed()
		}
		switch {
		case errors.Is(err, ErrNoHistoryApplication):
			return c.JSON(webhookHistory{History: []webhookHistoryEntry{}})
		case errors.Is(err, ErrProviderBusy):
			return apierrors.Unavailable("GetHistory.Unavailable", "the webhook service is busy; try again shortly")
		case errors.Is(err, ErrHistoryEventType):
			return apierrors.Internal("GetHistory.EventTypeLookupFailed", "failed to look up the event type of a webhook delivery")
		case err != nil:
			return historyLookupFailed()
		}
		out, ok := projectHistory(org, page)
		if !ok {
			return historyLookupFailed()
		}
		return c.JSON(out)
	}))
}

func projectHistory(org uuid.UUID, page BoundHistory) (webhookHistory, bool) {
	if page.Organization != org || len(page.Endpoints) > maxHistoryEndpoints || len(page.Attempts) > len(page.Endpoints)*historyAttemptsPerEndpoint {
		return webhookHistory{}, false
	}
	hooks := make(map[string]string, len(page.Endpoints))
	for _, hook := range page.Endpoints {
		if _, found := hooks[hook.ID]; found || !endpointID.MatchString(hook.ID) || !validWebhookURL(hook.URL) {
			return webhookHistory{}, false
		}
		hooks[hook.ID] = hook.URL
	}
	out := webhookHistory{History: make([]webhookHistoryEntry, 0, len(page.Attempts))}
	counts := make(map[string]int, len(page.Endpoints))
	seen := make(map[string]struct{}, len(page.Attempts))
	remaining := maxHistoryText
	for _, a := range page.Attempts {
		address, found := hooks[a.EndpointID]
		_, duplicate := seen[a.ID]
		if !found || duplicate || counts[a.EndpointID] == historyAttemptsPerEndpoint || !endpointID.MatchString(a.ID) ||
			!strings.HasPrefix(a.MessageID, "msg_") || !endpointID.MatchString(a.MessageID) || !validMessageTime(a.Timestamp) ||
			(a.EventType == "") != a.EventTypeGone || len(a.EventType) > 255 || len(a.Response) > remaining || a.ResponseDurationMs < 0 ||
			(a.ResponseStatusCode != 0 && (a.ResponseStatusCode < 100 || a.ResponseStatusCode > 599)) ||
			(a.TriggerType != "scheduled" && a.TriggerType != "manual") {
			return webhookHistory{}, false
		}
		switch a.Status {
		case "success", "fail", "pending", "sending":
		default:
			return webhookHistory{}, false
		}
		counts[a.EndpointID]++
		seen[a.ID] = struct{}{}
		remaining -= len(a.Response)
		out.History = append(out.History, webhookHistoryEntry{Date: a.Timestamp.UTC(), HookID: a.EndpointID, HookURL: address,
			EventType: a.EventType, Status: a.Status, ResponseStatusText: a.Response, ResponseStatusCode: a.ResponseStatusCode,
			MessageID: a.MessageID, AttemptID: a.ID, ResponseDurationMs: a.ResponseDurationMs, TriggerType: a.TriggerType})
	}
	return out, true
}

func historyLookupFailed() error {
	return apierrors.Internal("GetHistory.LookupFailed", "failed to look up the organization's webhook history")
}
