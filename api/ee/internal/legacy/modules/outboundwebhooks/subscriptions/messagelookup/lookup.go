// Package messagelookup finds one message's delivery to one webhook endpoint
// in Svix: the endpoint, the message with its payload, and that endpoint's
// attempts at it.
//
// The delivery detail and the resend both start here, so what the console
// shows as a delivery of this endpoint and what the resend agrees to deliver
// again cannot disagree. A resend of a message the endpoint never received
// would replay any past event of the organization to any of its endpoints.
package messagelookup

import (
	"context"
	"errors"
	"fmt"

	svix "github.com/svix/svix-webhooks/go"
	"github.com/svix/svix-webhooks/go/models"

	svixhelper "github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/svix"
)

// attemptsLimit is how many of the endpoint's attempts at one message are read:
// Svix's automatic schedule plus manual resends. It is one page, the newest.
const attemptsLimit uint64 = 50

// destinationsPageSize is how many endpoints are read per page when looking for
// this one among a message's destinations. It is the largest page the module
// asks Svix for anywhere.
const destinationsPageSize uint64 = 100

var (
	// ErrWebhookNotFound is an endpoint Svix does not have in this application.
	ErrWebhookNotFound = errors.New("webhook endpoint not found")
	// ErrMessageNotFound is a message Svix has no trace of for this endpoint:
	// neither the message nor an attempt at it.
	ErrMessageNotFound = errors.New("message not found")
	// ErrNotDelivered is a message Svix has, never sent to this endpoint.
	ErrNotDelivered = errors.New("message was not delivered to this webhook endpoint")
)

// Located is a message's delivery to one endpoint, as far as Svix still has it.
type Located struct {
	Endpoint models.EndpointOut
	// Message is nil when Svix no longer has the message, though it still
	// lists the endpoint's attempts at it.
	Message *models.MessageOut
	// Attempts are the endpoint's attempts at the message, newest first. Empty
	// when the message is queued for the endpoint and not yet attempted.
	Attempts []models.MessageAttemptOut
}

// PayloadAvailable reports whether Svix still holds the message's payload, so
// it can be shown and resent.
func (l *Located) PayloadAvailable() bool {
	return l.Message != nil && !payloadGone(l.Message.Payload)
}

// Locate finds the delivery of messageID to webhookID in appID's Svix
// application. It answers ErrWebhookNotFound, ErrMessageNotFound or
// ErrNotDelivered when there is none; any other error is a failed Svix call,
// wrapped.
//
// webhookID may be the endpoint's id or its uid. Everything after the endpoint
// is read matches on the endpoint's id, the one attempts and destinations
// carry.
//
// A message whose payload has expired, or that Svix no longer has at all while
// it still lists attempts at it, is still located: that is a delivery that
// happened, whose content is gone.
func Locate(ctx context.Context, client *svix.Svix, appID, webhookID, messageID string) (*Located, error) {
	endpoint, err := client.Endpoint.Get(ctx, appID, webhookID)
	if err != nil {
		if svixhelper.IsNotFoundStatus(err) {
			return nil, ErrWebhookNotFound
		}
		return nil, fmt.Errorf("get endpoint: %w", err)
	}

	located := &Located{Endpoint: *endpoint, Attempts: []models.MessageAttemptOut{}}
	endpointID := endpoint.Id

	// The endpoint's attempts only: endpoint_id keeps another endpoint's
	// deliveries of the same message out. The content is each attempt's
	// response text, which the detail shows.
	attempts, err := client.MessageAttempt.ListByMsg(ctx, appID, messageID, &svix.MessageAttemptListByMsgOptions{
		EndpointId:  &endpointID,
		Limit:       new(attemptsLimit),
		WithContent: new(true),
	})
	switch {
	case err == nil:
		// Checked here as well: an attempt counts as proof that the message
		// reached this endpoint, which the resend relies on, so it must not
		// rest on a server honouring a query option (the open-source Svix
		// server does not implement every one).
		for _, attempt := range attempts.Data {
			if attempt.EndpointId == endpointID {
				located.Attempts = append(located.Attempts, attempt)
			}
		}
	case svixhelper.IsNotFoundStatus(err):
		// No attempt to report; whether that is a queued message or none at
		// all is decided below.
	default:
		return nil, fmt.Errorf("list the endpoint's attempts at the message: %w", err)
	}

	message, err := client.Message.Get(ctx, appID, messageID, &svix.MessageGetOptions{WithContent: new(true)})
	switch {
	case err == nil:
		located.Message = message
	case svixhelper.IsNotFoundStatus(err):
		if len(located.Attempts) == 0 {
			return nil, ErrMessageNotFound
		}
		// The message expired before its attempts did.
		return located, nil
	default:
		return nil, fmt.Errorf("get message: %w", err)
	}

	if len(located.Attempts) > 0 {
		return located, nil
	}

	// A message with no attempt here was either never sent to this endpoint
	// or is queued for it; only its destinations tell which.
	delivered, err := deliveredTo(ctx, client, appID, messageID, endpointID)
	if err != nil {
		return nil, err
	}
	if !delivered {
		return nil, ErrNotDelivered
	}
	return located, nil
}

// deliveredTo reports whether Svix lists endpointID, an endpoint's id, among
// the endpoints messageID was sent to, paging through them all.
func deliveredTo(ctx context.Context, client *svix.Svix, appID, messageID, endpointID string) (bool, error) {
	var iterator *string
	for {
		page, err := client.MessageAttempt.ListAttemptedDestinations(ctx, appID, messageID, &svix.MessageAttemptListAttemptedDestinationsOptions{
			Limit:    new(destinationsPageSize),
			Iterator: iterator,
		})
		if err != nil {
			if svixhelper.IsNotFoundStatus(err) {
				return false, nil
			}
			return false, fmt.Errorf("list the message's destinations: %w", err)
		}
		for _, destination := range page.Data {
			if destination.Id == endpointID {
				return true, nil
			}
		}
		if page.Done || page.Iterator == nil {
			return false, nil
		}
		iterator = page.Iterator
	}
}

// payloadGone reports whether a payload Svix returned is no payload: absent,
// empty, or the marker {"expired": true}. Svix keeps a message's content for a
// retention period, after which the message stays and its payload does not.
// The exact form Svix gives an expired or expunged payload is not documented
// in the SDK, which is why this one function decides it.
func payloadGone(payload map[string]any) bool {
	if len(payload) == 0 {
		return true
	}
	expired, ok := payload["expired"].(bool)
	return len(payload) == 1 && ok && expired
}
