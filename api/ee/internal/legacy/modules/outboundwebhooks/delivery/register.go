package delivery

import (
	"github.com/gofiber/fiber/v3"
	"github.com/kaitencloud/kaiten/api/pkg/subscribers"
	svix "github.com/svix/svix-webhooks/go"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/inbox"
)

// RegisterSubscriber wires the delivery event handler on the /dapr group
// and returns the subscription metadata for the sidecar discovery endpoint. quota
// counts each event against the organization's licence; see Quota.
func RegisterSubscriber(daprGroup fiber.Router, svixClient *svix.Svix, inboxStore *inbox.Store, quota Quota) subscribers.DaprHTTPSubscriber {
	h := NewHandler(svixClient, inboxStore, quota)
	daprGroup.Post(Route, h.Handle)

	return subscribers.DaprHTTPSubscriber{
		PubsubName: PubsubName,
		Topic:      Topic,
		Route:      "/dapr" + Route,
	}
}
