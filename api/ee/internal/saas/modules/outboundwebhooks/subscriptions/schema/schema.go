// Package schema holds the request/response types and event-name mapping
// for the outbound webhook subscription API, ported from kaiten's
// internal/modules/outwebhooks/schema.
package schema

import (
	"regexp"
	"strings"
	"time"
)

// A subscription names the events it wants by their type, the key the Kaiten
// API publishes each event under in its OpenAPI webhooks (for example
// com.kaiten.license.v1.created) -- and the Svix event type the provisioning
// imports from that same document. It is passed to Svix as is, so an event the
// API adds can be subscribed to with no change here.

// eventTypePattern is the shape of every type the API publishes: a lowercase
// dotted path under com.kaiten, a version segment, then the action.
var eventTypePattern = regexp.MustCompile(`^com\.kaiten\.[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*\.v[1-9][0-9]*\.[a-z][a-z0-9_]*$`)

// InvalidEventTypes returns the entries of eventTypes that are not shaped like
// an event type -- a name such as CUSTOMER_CREATION sent by an older client, or
// a typo. Svix would take them as filters that never match, so the handlers
// refuse them instead.
func InvalidEventTypes(eventTypes []string) []string {
	var invalid []string
	for _, eventType := range eventTypes {
		if !eventTypePattern.MatchString(eventType) {
			invalid = append(invalid, eventType)
		}
	}
	return invalid
}

// svixIDPattern is the shape of an identifier Svix scopes to one application:
// an endpoint id (ep_...), a message id (msg_...), or an endpoint uid. The SDK
// substitutes path ids into the request URL without escaping them, so an id
// holding '/', '?', '%' or a space could address another Svix resource than
// the one named. The pattern admits the characters Svix ids and uids are made
// of and nothing that has a meaning in a URL.
var svixIDPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$`)

// ValidSvixID reports whether s can stand as an application-internal Svix
// identifier (ep_..., msg_..., or an endpoint uid such as kaiten-onboarding)
// in a URL path without altering it. Handlers refuse a path id that is not one
// before any Svix call.
func ValidSvixID(s string) bool {
	// The leading alphanumeric refuses "." and ".."; dots after it stay
	// inside the one path segment the id fills.
	return svixIDPattern.MatchString(s)
}

// ValidMessageID reports whether s is a Svix message id: the msg_ prefix and
// a ValidSvixID. A message's eventId, which Svix would also accept on some
// calls, is refused, because the message routes call Svix with ids only.
func ValidMessageID(s string) bool {
	return strings.HasPrefix(s, "msg_") && ValidSvixID(s)
}

// WebhookDeliveryStatus represents the status of a webhook delivery attempt.
type WebhookDeliveryStatus string

const (
	WebhookDeliveryStatusSuccess WebhookDeliveryStatus = "success"
	WebhookDeliveryStatusPending WebhookDeliveryStatus = "pending"
	WebhookDeliveryStatusFail    WebhookDeliveryStatus = "fail"
	WebhookDeliveryStatusSending WebhookDeliveryStatus = "sending"
)

// Webhook represents a webhook endpoint configuration.
type Webhook struct {
	ID            string   `json:"id" doc:"Webhook endpoint identifier"`
	URL           string   `json:"url" doc:"The URL to send webhook events to"`
	EventTypes    []string `json:"eventTypes" doc:"Event types this webhook subscribes to, as the Kaiten API publishes them (e.g. com.kaiten.license.v1.created)"`
	SigningSecret string   `json:"signingSecret,omitempty" doc:"The signing secret used to verify webhook payloads"`
	CreatedAt     string   `json:"createdAt,omitempty" doc:"When the webhook was created, RFC 3339 in UTC"`
	UpdatedAt     string   `json:"updatedAt,omitempty" doc:"When the webhook was last updated, RFC 3339 in UTC"`
}

// Timestamp formats a Svix timestamp for a Webhook: RFC 3339 in UTC with the
// fractional seconds Svix sent, the format encoding/json gives a time.Time and
// so the one the history's date already has. It replaces Go's time.String()
// text ("2026-02-25 10:11:12.123 +0000 UTC"), which only some parsers read.
func Timestamp(t time.Time) string {
	return t.UTC().Format(time.RFC3339Nano)
}

// CreateWebhookInput represents the input for creating a webhook.
type CreateWebhookInput struct {
	URL        string   `json:"url" doc:"The URL to send webhook events to"`
	EventTypes []string `json:"eventTypes" doc:"Event types to subscribe to, as the Kaiten API publishes them (e.g. com.kaiten.license.v1.created)"`
}

// UpdateWebhookInput represents the input for updating a webhook. Its
// eventTypes may be empty only for a webhook that has no event filter, which
// then keeps receiving every event.
type UpdateWebhookInput struct {
	URL        string   `json:"url" doc:"The URL to send webhook events to"`
	EventTypes []string `json:"eventTypes" doc:"Event types to subscribe to, as the Kaiten API publishes them (e.g. com.kaiten.license.v1.created). Empty (absent, null or []) only for a webhook without an event filter, which then keeps receiving every event; a webhook with a filter is refused an empty one."`
}

// WebhookTriggerType says why a delivery attempt was made.
type WebhookTriggerType string

const (
	// WebhookTriggerScheduled is a first attempt or an automatic retry.
	WebhookTriggerScheduled WebhookTriggerType = "scheduled"
	// WebhookTriggerManual is a resend someone asked for.
	WebhookTriggerManual WebhookTriggerType = "manual"
)

// WebhookHistoryEntry represents a single webhook delivery attempt in history.
type WebhookHistoryEntry struct {
	Date               time.Time             `json:"date" doc:"Date and time when the webhook was delivered"`
	HookID             string                `json:"hookId" doc:"The identifier of the webhook endpoint"`
	HookURL            string                `json:"hookUrl" doc:"The endpoint URL the webhook was sent to"`
	EventType          string                `json:"eventType" doc:"The type of the event delivered (e.g. com.kaiten.license.v1.created); empty only when Svix no longer has the delivered message"`
	Status             WebhookDeliveryStatus `json:"status" enum:"success,pending,fail,sending" doc:"Delivery status"`
	ResponseStatusCode int                   `json:"responseStatusCode,omitempty" doc:"HTTP response status code from the endpoint"`
	ResponseStatusText string                `json:"responseStatusText,omitempty" doc:"HTTP response status text from the endpoint"`
	MessageID          string                `json:"messageId,omitempty" doc:"Svix message id: pass it to GET /webhooks/{hookId}/messages/{messageId}"`
	AttemptID          string                `json:"attemptId,omitempty" doc:"Svix attempt id"`
	ResponseDurationMs int64                 `json:"responseDurationMs,omitempty" doc:"How long the endpoint took to answer, in milliseconds; absent when it has not answered"`
	TriggerType        WebhookTriggerType    `json:"triggerType,omitempty" enum:"scheduled,manual" doc:"Whether the attempt was scheduled by Svix or a manual resend"`
}

// WebhookHistoryResponse represents the response for webhook history.
type WebhookHistoryResponse struct {
	History []WebhookHistoryEntry `json:"history" doc:"List of webhook delivery attempts"`
}

// WebhookAttempt is one attempt at delivering a message to one webhook
// endpoint: the first one, an automatic retry, or a manual resend.
type WebhookAttempt struct {
	ID                 string                `json:"id" doc:"Svix attempt id"`
	Timestamp          time.Time             `json:"timestamp" doc:"When the attempt was made"`
	Status             WebhookDeliveryStatus `json:"status" enum:"success,pending,fail,sending" doc:"Outcome of this attempt"`
	ResponseStatusCode int                   `json:"responseStatusCode,omitempty" doc:"HTTP status code the endpoint answered with; absent when it did not answer"`
	Response           string                `json:"response,omitempty" doc:"What the endpoint answered, as text; only on a delivery's detail"`
	ResponseDurationMs int64                 `json:"responseDurationMs,omitempty" doc:"How long the endpoint took to answer, in milliseconds; absent when it has not answered"`
	TriggerType        WebhookTriggerType    `json:"triggerType" enum:"scheduled,manual" doc:"Whether the attempt was scheduled by Svix or a manual resend"`
}

// WebhookMessageDetail is one message's delivery to one webhook endpoint: the
// event it carried and that endpoint's attempts at it.
//
// Payload is the message as Svix holds it, decoded and encoded again: the same
// JSON value as the body that was sent, not the same bytes (key order, numbers
// beyond 2^53), so it cannot be used to check a signature. For a chat endpoint
// it is the event before the chat transformation, not the chat message the
// endpoint received; ChatService says when.
type WebhookMessageDetail struct {
	MessageID        string           `json:"messageId" doc:"Svix message id"`
	EventID          string           `json:"eventId,omitempty" doc:"Id of the Kaiten event the message carried"`
	EventType        string           `json:"eventType,omitempty" doc:"Type of the event (e.g. com.kaiten.license.v1.created); absent when Svix no longer has the message"`
	Timestamp        *time.Time       `json:"timestamp,omitempty" doc:"When the message was created; absent when Svix no longer has the message"`
	PayloadAvailable bool             `json:"payloadAvailable" doc:"Whether Svix still holds the payload; false once it has expired"`
	Payload          map[string]any   `json:"payload" doc:"The event as published, re-serialized; null when payloadAvailable is false"`
	ChatService      string           `json:"chatService,omitempty" enum:"Slack,Google Chat" doc:"The chat service the endpoint is, when it received a chat message built from payload rather than payload itself"`
	Attempts         []WebhookAttempt `json:"attempts" doc:"This endpoint's attempts at the message, newest first; empty while the first one is queued"`
}

// WebhookRef is the webhook endpoint a list of its deliveries belongs to. Its
// timestamps are time.Time, so RFC 3339 on the wire.
type WebhookRef struct {
	ID        string    `json:"id" doc:"Webhook endpoint identifier"`
	URL       string    `json:"url" doc:"The URL the webhook sends events to"`
	CreatedAt time.Time `json:"createdAt" doc:"When the webhook was created"`
	UpdatedAt time.Time `json:"updatedAt" doc:"When the webhook was last updated"`
}

// WebhookMessage is one message's delivery to one webhook endpoint, as a list
// shows it: the message-level status Svix reports for that endpoint, and, when
// they are known, how many attempts it took and the last one.
type WebhookMessage struct {
	MessageID   string                `json:"messageId" doc:"Svix message id: pass it to GET /webhooks/{webhookId}/messages/{messageId}"`
	EventID     string                `json:"eventId,omitempty" doc:"Id of the Kaiten event the message carried"`
	EventType   string                `json:"eventType" doc:"Type of the event (e.g. com.kaiten.license.v1.created)"`
	Timestamp   time.Time             `json:"timestamp" doc:"When the message was created"`
	Status      WebhookDeliveryStatus `json:"status" enum:"success,pending,fail,sending" doc:"Status of the delivery to this endpoint; pending with nextAttempt set means it failed and a retry is scheduled"`
	NextAttempt *time.Time            `json:"nextAttempt,omitempty" doc:"When Svix will next try this delivery"`
	// AttemptCount is a pointer because 0 is an answer (queued, not yet
	// attempted) and absent is another (not asked for, or not known).
	AttemptCount *int            `json:"attemptCount,omitempty" doc:"How many attempts the endpoint received; absent when not asked for or not provably complete"`
	LastAttempt  *WebhookAttempt `json:"lastAttempt,omitempty" doc:"The newest attempt, without the response text; absent with attemptCount"`
}

// WebhookMessagesSummary counts the messages of a list by status.
type WebhookMessagesSummary struct {
	Total     int `json:"total" doc:"Messages in the list"`
	Delivered int `json:"delivered" doc:"Messages delivered (success)"`
	Failed    int `json:"failed" doc:"Messages that will not be delivered: retries exhausted, or canceled (fail)"`
	Pending   int `json:"pending" doc:"Messages not yet delivered: pending or sending"`
}

// WebhookMessagesResponse is the most recent deliveries to one webhook
// endpoint, one entry per message.
type WebhookMessagesResponse struct {
	Webhook  WebhookRef             `json:"webhook" doc:"The webhook endpoint the deliveries went to"`
	Messages []WebhookMessage       `json:"messages" doc:"Its most recent deliveries, newest first; [] when there is none"`
	Summary  WebhookMessagesSummary `json:"summary" doc:"Counts over messages"`
	HasMore  bool                   `json:"hasMore" doc:"Whether older deliveries exist beyond messages"`
}

// ResendWebhookMessageResponse acknowledges a resend Svix accepted. The
// attempt it causes arrives later, as a manual attempt in the delivery's
// detail.
type ResendWebhookMessageResponse struct {
	MessageID string `json:"messageId" doc:"Svix message id resent"`
	WebhookID string `json:"webhookId" doc:"Webhook endpoint it is resent to"`
}
