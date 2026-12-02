package updatewebhook

import (
	"context"
	"fmt"
	"log/slog"
	"strings"

	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	svix "github.com/svix/svix-webhooks/go"
	"github.com/svix/svix-webhooks/go/models"
	"github.com/svix/svix-webhooks/go/utils"

	svixhelper "github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/svix"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/chatformat"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/schema"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
)

type Handler struct {
	svixClient *svix.Svix
}

func NewHandler(svixClient *svix.Svix) *Handler {
	return &Handler{svixClient: svixClient}
}

// Handle changes a webhook's URL and event types and nothing else: its signing
// secret is kept (a patch never names it), and its chat transformation follows
// the new URL, so an endpoint edited from a Slack or Google Chat URL to another
// one, or the other way round, never keeps the format of the old one.
//
// An empty eventTypes (absent, null or []) is accepted only for a webhook
// that has no event filter and so receives every event. The edit keeps it
// that way, so changing only its URL does not narrow it for good. A webhook
// that has a filter is refused an empty one and is never made filterless
// here, as POST /webhooks never makes one. That check needs the stored
// endpoint, so an unknown id answers 404 before it.
func (h *Handler) Handle(ctx context.Context, webhookID string, command *Command) (*schema.Webhook, error) {
	if !schema.ValidSvixID(webhookID) {
		return nil, kaitenerrors.Validation("UpdateWebhook.InvalidWebhookID", "webhookId must be a webhook id, such as ep_2abc")
	}

	if command.URL == "" {
		return nil, kaitenerrors.Validation("UpdateWebhook.MissingURL", "url is required")
	}
	if invalid := schema.InvalidEventTypes(command.EventTypes); len(invalid) > 0 {
		return nil, kaitenerrors.Validation("UpdateWebhook.InvalidEventTypes",
			fmt.Sprintf("eventTypes must be event types as the Kaiten API publishes them, e.g. com.kaiten.license.v1.created; got %s", strings.Join(invalid, ", ")))
	}

	p, ok := principal.FromContext(ctx)
	if !ok {
		return nil, kaitenerrors.Unauthorized("UpdateWebhook.MissingPrincipal", "no authenticated caller in context")
	}

	appID := externalid.DeriveOrganizationID(p.ExternalOrganizationID).String()

	// The stored endpoint comes first: its URL says what the edit does to the
	// chat transformation, its disabled flag whether the edit re-enables it,
	// its filter whether an empty eventTypes is allowed, and an unknown id
	// answers 404 before anything is written.
	stored, err := h.svixClient.Endpoint.Get(ctx, appID, webhookID)
	if err != nil {
		slog.ErrorContext(ctx, "failed to get endpoint from Svix", "error", err, "appID", appID, "webhookID", webhookID)
		return nil, svixhelper.MapError(err)
	}

	// Keeping every event is the only reading of an empty eventTypes, and
	// only for an endpoint that already receives every event. Refused here,
	// nothing has been written yet.
	keepEveryEvent := len(command.EventTypes) == 0
	if keepEveryEvent && len(stored.FilterTypes) > 0 {
		return nil, kaitenerrors.Validation("UpdateWebhook.MissingEventTypes",
			"eventTypes is required; only a webhook without an event filter can keep receiving every event")
	}

	oldService, _ := chatformat.For(stored.Url)
	newService, _ := chatformat.For(command.URL)

	// Leaving chat, the transformation goes off before the URL changes. If
	// the patch then fails, a chat service receives raw events it refuses,
	// which Svix retries; the other order would send chat messages to the
	// customer's own endpoint.
	leavingChat := oldService != "" && newService == ""
	if leavingChat {
		if err := chatformat.Disable(ctx, h.svixClient, appID, webhookID); err != nil {
			slog.ErrorContext(ctx, "failed to disable chat transformer before an update", "service", oldService, "error", err, "appID", appID, "webhookID", webhookID)
			return nil, svixhelper.MapError(err)
		}
	}

	// PATCH, not PUT: a PUT replaces the whole endpoint, clearing a uid,
	// description, metadata, channels or throttle set anywhere else. Only
	// the URL and the event types are this route's to change. A filterless
	// endpoint keeping every event is sent no filterTypes at all: absent is
	// the one value that leaves Svix's filter untouched, where null or []
	// would be a write of it.
	patch := models.EndpointPatch{Url: &command.URL}
	if !keepEveryEvent {
		patch.FilterTypes = utils.NewNullable(command.EventTypes)
	}
	// An edit has always re-enabled an endpoint Svix had disabled after
	// repeated failures -- the PUT this replaces did, by omission. Keep that:
	// whoever just fixed the URL wants deliveries back.
	if stored.Disabled != nil && *stored.Disabled {
		patch.Disabled = new(false)
	}

	endpoint, err := h.svixClient.Endpoint.Patch(ctx, appID, webhookID, patch)
	if err != nil {
		slog.ErrorContext(ctx, "failed to update endpoint in Svix", "error", err, "svixResponse", svixhelper.ResponseBody(err), "appID", appID, "webhookID", webhookID)
		if leavingChat {
			h.restoreTransformer(ctx, appID, webhookID, oldService)
		}
		return nil, svixhelper.MapError(err)
	}

	// Entering or staying on chat, the transformation is applied after the
	// URL changed, every time: it is idempotent, replaces the other
	// service's code on a Slack to Google Chat edit, and repairs an endpoint
	// whose transformation was lost. A failure here is answered as one; the
	// same PUT again converges, since every step is derived from the stored
	// URL.
	if err := chatformat.Apply(ctx, h.svixClient, appID, webhookID, command.URL); err != nil {
		slog.ErrorContext(ctx, "failed to apply chat transformer after an update", "service", newService, "error", err, "appID", appID, "webhookID", webhookID)
		return nil, svixhelper.MapError(err)
	}

	return &schema.Webhook{
		ID:         endpoint.Id,
		URL:        endpoint.Url,
		EventTypes: endpoint.FilterTypes,
		CreatedAt:  schema.Timestamp(endpoint.CreatedAt),
		UpdatedAt:  schema.Timestamp(endpoint.UpdatedAt),
	}, nil
}

// restoreTransformer re-enables the transformation of the chat service the
// endpoint still points at, after an update that disabled it failed. The most
// ordinary such failure is Svix refusing the new URL (422); without this, the
// endpoint would stay on its chat URL with its transformation off, and the
// chat service would refuse every delivery until someone edited it again.
//
// A failed patch may still have been applied: a timeout after the request was
// sent, or a 5xx once Svix had stored it. So the URL the endpoint now holds
// decides, read again, and not the error: still the chat URL, the
// transformation goes back on; already the customer's own URL, it stays off,
// since chat messages must never reach that endpoint. An endpoint that cannot
// be read is left as it is, for the same reason.
//
// It is best effort: its own failure is logged, and the caller answers with
// the update's error. It runs even if the caller has gone away, since leaving
// the endpoint half-edited is what it exists to prevent.
func (h *Handler) restoreTransformer(ctx context.Context, appID, webhookID, service string) {
	ctx = context.WithoutCancel(ctx)
	current, err := h.svixClient.Endpoint.Get(ctx, appID, webhookID)
	if err != nil {
		slog.ErrorContext(ctx, "failed to read the endpoint after a failed update, so its chat transformer stays off; its deliveries may be refused until it is edited again",
			"service", service, "error", err, "appID", appID, "webhookID", webhookID)
		return
	}
	if currentService, _ := chatformat.For(current.Url); currentService == "" {
		slog.WarnContext(ctx, "the failed update changed the endpoint's URL after all; its chat transformer stays off",
			"service", service, "appID", appID, "webhookID", webhookID)
		return
	}
	if err := chatformat.Apply(ctx, h.svixClient, appID, webhookID, current.Url); err != nil {
		slog.ErrorContext(ctx, "failed to restore chat transformer after a failed update; the endpoint's deliveries will be refused until it is edited again",
			"service", service, "error", err, "appID", appID, "webhookID", webhookID)
	}
}
