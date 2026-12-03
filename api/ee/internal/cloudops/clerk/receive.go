// Package clerk adapts the retained Clerk delete callback to a typed local
// operation. It is not mounted until the installation has its own verified
// signing key, bound mapping and replay-safe deletion service.
package clerk

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/ee/internal/cloudops/svixsig"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
)

const maxBodyBytes = svixsig.MaxBodyBytes

var (
	ErrSignature = errors.New("Clerk signature rejected")
	ErrUnbound   = errors.New("Clerk resource does not belong to the bound installation")
)

type Signature struct {
	ID, Timestamp, Value string
}

// Verifier is configured with a key for only one Clerk instance and checks
// the original body, delivery ID, timestamp window and signed digest. The
// implementation must not select the key from request data or trust a gateway
// header as proof. Only a signature failure returns ErrSignature; dependency
// failures must be reported separately and remain retryable to the provider.
type Verifier interface {
	VerifyClerk(context.Context, []byte, Signature) error
}

type Kind string

const (
	DeleteOrganization Kind = "organization.deleted"
	DeleteUser         Kind = "user.deleted"
	DeleteMembership   Kind = "organizationMembership.deleted"
)

type Deletion struct {
	Kind
	Issuer, DeliveryID string
	Organization, User uuid.UUID
	// A Clerk membership ID, not only the member pair. A delayed deletion
	// for a prior membership must not delete a newly created one.
	MembershipID string
}

// Deleter binds the verified issuer and immutable resource identities to
// current server-owned records and atomically applies/replays a supported
// delete. It must not treat a signature, a derived UUID, or a user-supplied
// tenant as authority. (false, nil) means already disposed, definitely
// absent, or a verified obsolete membership; it never means unknown work.
type Deleter interface {
	ApplyClerkDeletion(context.Context, Deletion) (changed bool, err error)
}

// Register mounts the legacy route on an integration route group, never
// inside a tenant, Platform, or Dapr group. issuer and verifier must be the
// paired server configuration for exactly one installation.
func Register(integration fiber.Router, issuer string, verifier Verifier, deleter Deleter) {
	integration.Post(EventPath, func(c fiber.Ctx) error {
		if !providerID(issuer, "ins_") || verifier == nil || deleter == nil {
			return c.SendStatus(fiber.StatusServiceUnavailable)
		}
		ctx, cancel := context.WithTimeout(c.Context(), verificationBudget)
		defer cancel()
		status, deliveryID := verifyRequest(ctx, c, verifier)
		if status != fiber.StatusOK {
			return c.SendStatus(status)
		}

		var evt struct {
			Type     Kind            `json:"type"`
			Instance string          `json:"instance_id"`
			Data     json.RawMessage `json:"data"`
		}
		if err := json.Unmarshal(c.BodyRaw(), &evt); err != nil || evt.Type == "" {
			return c.SendStatus(fiber.StatusBadRequest)
		}
		if evt.Instance != "" && evt.Instance != issuer {
			return c.SendStatus(fiber.StatusForbidden)
		}
		deletion := Deletion{Kind: evt.Type, Issuer: issuer, DeliveryID: deliveryID}
		switch evt.Type {
		case DeleteOrganization, DeleteUser, DeleteMembership:
			if !setResources(&deletion, evt.Data) {
				return c.SendStatus(fiber.StatusBadRequest)
			}
		default:
			// Clerk sends create/update events too. JIT owns those, and no
			// destructive operation is authorized by an unknown event type.
			return c.SendStatus(fiber.StatusNoContent)
		}
		if ctx.Err() != nil {
			return c.SendStatus(fiber.StatusServiceUnavailable)
		}
		changed, err := deleter.ApplyClerkDeletion(ctx, deletion)
		switch {
		case errors.Is(err, ErrUnbound):
			return c.SendStatus(fiber.StatusForbidden)
		case err != nil:
			return c.SendStatus(fiber.StatusServiceUnavailable)
		case !changed:
			return c.SendStatus(fiber.StatusNoContent)
		default:
			return c.SendStatus(fiber.StatusOK)
		}
	})
}

func singleHeader(c fiber.Ctx, key string) string {
	values := c.Request().Header.PeekAll(key)
	if len(values) != 1 {
		return ""
	}
	return string(values[0])
}

func setResources(deletion *Deletion, data json.RawMessage) bool {
	var payload struct {
		ID           string `json:"id"`
		Organization struct {
			ID string `json:"id"`
		} `json:"organization"`
		PublicUserData struct {
			ID string `json:"user_id"`
		} `json:"public_user_data"`
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		return false
	}
	switch deletion.Kind {
	case DeleteOrganization:
		if !providerID(payload.ID, "org_") {
			return false
		}
		deletion.Organization = externalid.DeriveOrganizationID(payload.ID)
	case DeleteUser:
		if !providerID(payload.ID, "user_") {
			return false
		}
		deletion.User = externalid.DeriveUserID(payload.ID)
	case DeleteMembership:
		if !providerID(payload.ID, "orgmem_") || !providerID(payload.Organization.ID, "org_") || !providerID(payload.PublicUserData.ID, "user_") {
			return false
		}
		deletion.Organization = externalid.DeriveOrganizationID(payload.Organization.ID)
		deletion.User = externalid.DeriveUserID(payload.PublicUserData.ID)
		deletion.MembershipID = payload.ID
	default:
		return false
	}
	return true
}

func providerID(id, prefix string) bool {
	value, ok := strings.CutPrefix(id, prefix)
	if !ok || value == "" || len(id) > 128 {
		return false
	}
	for _, c := range value {
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '_' || c == '-') {
			return false
		}
	}
	return true
}
