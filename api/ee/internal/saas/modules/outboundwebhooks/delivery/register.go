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

	// Use the existing DLQ; this subscription does not declare a second one.
	return subscribers.DaprHTTPSubscriber{
		PubsubName:      PubsubName,
		Topic:           Topic,
		Route:           "/dapr" + Route,
		DeadLetterTopic: cdc.DeadLetterTopic,
	}
}
