package onboarding

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/ee/internal/cloudops/svixsig"
)

const maxCallbackBody = svixsig.MaxBodyBytes

var (
	ErrInvalidOnboardingSignature = errors.New("invalid onboarding signature")
	ErrOnboardingUnbound          = errors.New("onboarding event does not belong to the installation")
)

type SignedDelivery struct{ ID, Timestamp, Signature string }

// SignatureVerifier must use the separate, deployment-bound onboarding key
// (not Clerk's key), check timestamp freshness, and verify the original body.
// A malformed signature is distinct from unavailable key material.
type SignatureVerifier interface {
	VerifyOnboarding(context.Context, []byte, SignedDelivery) error
}

type EventKind string

const (
	InstanceDeployed  EventKind = "com.kaiten.instance.v1.deployed"
	InstanceDeleted   EventKind = "com.kaiten.instance.v1.deleted"
	CheckoutCompleted EventKind = "com.kaiten.checkout_session.v1.completed"
)

// VendorEvent contains identifiers only. The registry and trusted deployment
// choose the provider destination. ZoneHint, if present, is assertion data to
// compare against that mapping, never authority to select a provider account.
type VendorEvent struct {
	DeploymentID, ResourceID, ZoneHint uuid.UUID
	Kind                               EventKind
	DeliveryID                         string
	BodyDigest                         [sha256.Size]byte
}

// Acceptance proves that this exact scoped delivery was committed or can be
// proven as a replay of an existing disposition. A mere queue/worker call or
// ambiguous provider result cannot produce an acceptance.
type Acceptance struct {
	Event VendorEvent
	State AcceptanceState
}

type AcceptanceState string

const (
	Committed AcceptanceState = "committed"
	Replayed  AcceptanceState = "replayed"
)

// OwnedLifecycle must verify the event against the live KbK instance/checkout
// or durable pre-delete mapping. It owns the replay record and destination
// checks for each later effect. A valid signature is not resource ownership,
// and no paid grant gates vendor onboarding or accepted-payment recovery.
type OwnedLifecycle interface {
	AcceptOnboarding(context.Context, VendorEvent) (Acceptance, error)
}

// RegisterVendorIngress is an unmounted candidate for the legacy integration
// ingress, separate from the tenant, Platform, Dapr and Clerk routes. Do not
// enable it without the bound key, durable acceptor and installed retry proof.
func RegisterVendorIngress(group fiber.Router, deployment uuid.UUID, verifier SignatureVerifier, lifecycle OwnedLifecycle) {
	group.Post("/onboarding", func(c fiber.Ctx) error {
		c.Set(fiber.HeaderCacheControl, "no-store")
		if deployment == uuid.Nil || verifier == nil || lifecycle == nil {
			return c.SendStatus(fiber.StatusServiceUnavailable)
		}
		body := c.BodyRaw()
		if len(body) > maxCallbackBody {
			return c.SendStatus(fiber.StatusRequestEntityTooLarge)
		}
		headers := SignedDelivery{
			ID:        callbackHeader(c, "svix-id", svixsig.MaxDeliveryIDBytes),
			Timestamp: callbackHeader(c, "svix-timestamp", svixsig.MaxTimestampBytes),
			Signature: callbackHeader(c, "svix-signature", svixsig.MaxSignatureBytes),
		}
		if !svixsig.ValidDeliveryID(headers.ID) || headers.Timestamp == "" || headers.Signature == "" {
			return c.SendStatus(fiber.StatusUnauthorized)
		}
		ctx, cancel := context.WithTimeout(c.Context(), 10*time.Second)
		defer cancel()
		if err := verifier.VerifyOnboarding(ctx, body, headers); err != nil {
			if errors.Is(err, ErrInvalidOnboardingSignature) {
				return c.SendStatus(fiber.StatusUnauthorized)
			}
			return c.SendStatus(fiber.StatusServiceUnavailable)
		}
		if ctx.Err() != nil {
			return c.SendStatus(fiber.StatusServiceUnavailable)
		}

		var envelope struct {
			Type EventKind       `json:"type"`
			Data json.RawMessage `json:"data"`
		}
		if json.Unmarshal(body, &envelope) != nil || envelope.Type == "" {
			return c.SendStatus(fiber.StatusBadRequest)
		}
		event := VendorEvent{DeploymentID: deployment, Kind: envelope.Type, DeliveryID: headers.ID,
			BodyDigest: sha256.Sum256(body)}
		switch event.Kind {
		case InstanceDeployed, InstanceDeleted:
			var instance struct {
				ID       uuid.UUID `json:"id"`
				ZoneHint uuid.UUID `json:"deploymentZoneId"`
			}
			if json.Unmarshal(envelope.Data, &instance) != nil {
				return c.SendStatus(fiber.StatusBadRequest)
			}
			event.ResourceID, event.ZoneHint = instance.ID, instance.ZoneHint
		case CheckoutCompleted:
			var checkout struct {
				ID uuid.UUID `json:"sessionId"`
			}
			if json.Unmarshal(envelope.Data, &checkout) != nil {
				return c.SendStatus(fiber.StatusBadRequest)
			}
			event.ResourceID = checkout.ID
		default:
			// A subscription change must be reconciled with the deployed filter;
			// do not silently acknowledge a signed but unaccepted event.
			return c.SendStatus(fiber.StatusUnprocessableEntity)
		}
		if event.ResourceID == uuid.Nil {
			return c.SendStatus(fiber.StatusBadRequest)
		}
		receipt, err := lifecycle.AcceptOnboarding(ctx, event)
		switch {
		case errors.Is(err, ErrOnboardingUnbound):
			return c.SendStatus(fiber.StatusForbidden)
		case err != nil || ctx.Err() != nil || receipt.Event != event || (receipt.State != Committed && receipt.State != Replayed):
			return c.SendStatus(fiber.StatusServiceUnavailable)
		default:
			return c.JSON(fiber.Map{"status": "ok"})
		}
	})
}

func callbackHeader(c fiber.Ctx, name string, max int) string {
	values := c.Request().Header.PeekAll(name)
	if len(values) != 1 || len(values[0]) > max {
		return ""
	}
	return string(values[0])
}
