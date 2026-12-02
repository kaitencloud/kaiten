package getwebhookmessages

import (
	"time"

	"github.com/svix/svix-webhooks/go/models"

	svixhelper "github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/svix"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/schema"
)

// attemptWindow is the endpoint's most recent attempts, as far as they were
// read: newest first, and whether the listing reached its end.
type attemptWindow struct {
	attempts []models.MessageAttemptOut
	done     bool
}

// complete reports whether the window holds every attempt at a message created
// at createdAt. It does when the listing reached its end, or when the message
// is newer than the oldest attempt read: every attempt at a message comes after
// the message, so none of its attempts can lie beyond where the reading
// stopped. A tie is not proof.
func (w *attemptWindow) complete(createdAt time.Time) bool {
	if w.done {
		return true
	}
	if len(w.attempts) == 0 {
		return false
	}
	return createdAt.After(w.attempts[len(w.attempts)-1].Timestamp)
}

// covers reports whether the window reaches back past a message created at
// createdAt, so reading further could not complete it.
func (w *attemptWindow) covers(createdAt time.Time) bool {
	return w.done || (len(w.attempts) > 0 && w.attempts[len(w.attempts)-1].Timestamp.Before(createdAt))
}

// join maps a page of an endpoint's messages, newest first, to the list's
// entries. With a window, each message whose attempts the window provably
// holds in full gets its attempt count and last attempt; any other message
// gets neither rather than a count that would be wrong. Without one (the
// caller did not ask for attempts), none does.
func join(messages []models.EndpointMessageOut, window *attemptWindow) []schema.WebhookMessage {
	var byMessage map[string][]models.MessageAttemptOut
	if window != nil {
		byMessage = make(map[string][]models.MessageAttemptOut)
		for _, attempt := range window.attempts {
			byMessage[attempt.MsgId] = append(byMessage[attempt.MsgId], attempt)
		}
	}

	entries := make([]schema.WebhookMessage, 0, len(messages))
	for _, message := range messages {
		entry := schema.WebhookMessage{
			MessageID: message.Id,
			EventType: message.EventType,
			Timestamp: message.Timestamp.UTC(),
			Status:    svixhelper.MapMessageStatus(message.Status),
		}
		if message.EventId != nil {
			entry.EventID = *message.EventId
		}
		if message.NextAttempt != nil {
			entry.NextAttempt = new(message.NextAttempt.UTC())
		}

		if window != nil && window.complete(message.Timestamp) {
			attempts := byMessage[message.Id]
			entry.AttemptCount = new(len(attempts))
			if len(attempts) > 0 {
				last := svixhelper.MapAttempt(attempts[0])
				// The response text belongs to the detail, not to a list
				// that may hold a hundred of them.
				last.Response = ""
				entry.LastAttempt = &last
			}
		}

		entries = append(entries, entry)
	}
	return entries
}

// summarize counts entries by status; sending counts as pending, since both
// are deliveries not yet settled.
func summarize(entries []schema.WebhookMessage) schema.WebhookMessagesSummary {
	summary := schema.WebhookMessagesSummary{Total: len(entries)}
	for _, entry := range entries {
		switch entry.Status {
		case schema.WebhookDeliveryStatusSuccess:
			summary.Delivered++
		case schema.WebhookDeliveryStatusFail:
			summary.Failed++
		case schema.WebhookDeliveryStatusPending, schema.WebhookDeliveryStatusSending:
			summary.Pending++
		}
	}
	return summary
}
