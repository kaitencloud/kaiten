package delivery

import (
	"github.com/gofiber/fiber/v3"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/cdc"
	"github.com/kaitencloud/kaiten/api/pkg/subscribers"
)

// RegisterSubscriber wires the delivery event handler on the /dapr group
// and returns its subscription metadata for the sidecar discovery endpoint.
func RegisterSubscriber(daprGroup fiber.Router, h *Handler) subscribers.DaprHTTPSubscriber {
	daprGroup.Post(Route, h.Handle)

	subscription := subscribers.DaprHTTPSubscriber{
		PubsubName: PubsubName,
		Topic:      Topic,
		Route:      "/dapr" + Route,
	}
	if h.eventQuota != nil {
		// Split fallback uses the same existing DLQ while Core leaves it
		// unconsumed. This does not declare a second DLQ.
		subscription.DeadLetterTopic = cdc.DeadLetterTopic
	}
	return subscription
}
