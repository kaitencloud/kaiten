// Package subscriptions owns the Cloud managed-webhook tenant surface.
package subscriptions

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
)

const providerDeadline = 5 * time.Second

var (
	ErrNotFound = errors.New("scoped provider resource not found")
	endpointID  = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$`)
)

func canonicalEndpointID(id string) bool {
	return strings.HasPrefix(id, "ep_") && len(id) > len("ep_") && endpointID.MatchString(id)
}

// DiscoveryGrant preserves the existing nonzero webhook entitlement check and
// the distinction between denial and an unavailable check. This is read-only
// compatibility, not authorization to start any paid effect. Do not use a
// metering or usage-report API to implement it.
type DiscoveryGrant interface {
	WebhooksGranted(context.Context, uuid.UUID) (bool, error)
}

type Endpoint struct {
	ID, URL              string
	EventTypes           []string
	CreatedAt, UpdatedAt time.Time
}

// Metadata reads only from the bound provider application for the supplied
// organization. The adapter resolves the binding with deployment-owned data;
// neither its credential nor application ID is caller-selected. ErrNotFound
// must mean a definite scoped 404, not a timeout or unrecognized error.
type Metadata interface {
	ListEndpoints(context.Context, uuid.UUID) ([]Endpoint, error)
	GetEndpointWithSecret(context.Context, uuid.UUID, string) (Endpoint, string, error)
}

type webhook struct {
	ID            string   `json:"id"`
	URL           string   `json:"url"`
	EventTypes    []string `json:"eventTypes"`
	SigningSecret string   `json:"signingSecret,omitempty"`
	CreatedAt     string   `json:"createdAt,omitempty"`
	UpdatedAt     string   `json:"updatedAt,omitempty"`
}

func project(e Endpoint) webhook {
	return webhook{ID: e.ID, URL: e.URL, EventTypes: e.EventTypes,
		CreatedAt: e.CreatedAt.UTC().Format(time.RFC3339Nano), UpdatedAt: e.UpdatedAt.UTC().Format(time.RFC3339Nano)}
}

// RegisterMetadata mounts the retained read shapes on Core's authenticated
// tenant group. Register /webhooks/history first. Do not publish a list-only
// capability in the real server: the existing Console treats a 200 to GET
// /webhooks as availability of the whole management surface.
func RegisterMetadata(tenant fiber.Router, grant DiscoveryGrant, metadata Metadata) {
	tenant.Get("/webhooks", discoveredRead(grant, metadata != nil, func(c fiber.Ctx, ctx context.Context, org uuid.UUID) error {
		endpoints, err := metadata.ListEndpoints(ctx, org)
		if errors.Is(err, ErrNotFound) {
			// No provider application created yet; this is a known empty list.
			return c.JSON([]webhook{})
		}
		if err != nil {
			return providerFailure()
		}
		result := make([]webhook, 0, len(endpoints))
		for _, endpoint := range endpoints {
			result = append(result, project(endpoint))
		}
		return c.JSON(result)
	}))
	tenant.Get("/webhooks/:webhookId", discoveredRead(grant, metadata != nil, func(c fiber.Ctx, ctx context.Context, org uuid.UUID) error {
		id := c.Params("webhookId")
		if !endpointID.MatchString(id) {
			return apierrors.Validation("GetWebhook.InvalidWebhookID", "webhookId must be a webhook id, such as ep_2abc")
		}
		endpoint, key, err := metadata.GetEndpointWithSecret(ctx, org, id)
		if errors.Is(err, ErrNotFound) {
			return apierrors.NotFound("Svix.NotFound", "Webhook not found")
		}
		// A mismatched or incomplete response is not a successful secret read.
		// The id may be a UID, so the provider adapter validates the lookup
		// association; the canonical response ID can differ from the request.
		if err != nil || key == "" || !endpointID.MatchString(endpoint.ID) {
			return providerFailure()
		}
		result := project(endpoint)
		result.SigningSecret = key
		return c.JSON(result)
	}))
}

func discoveredRead(grant DiscoveryGrant, configured bool, next func(fiber.Ctx, context.Context, uuid.UUID) error) fiber.Handler {
	return func(c fiber.Ctx) error {
		c.Set(fiber.HeaderCacheControl, "no-store")
		cl, err := caller.Organization(c.Context())
		if err != nil {
			return err
		}
		if cl.UserID() == uuid.Nil || cl.OrganizationID() == uuid.Nil {
			return apierrors.Unauthorized("Webhooks.MissingPrincipal", "no authenticated caller in context")
		}
		if err := cl.Require(scope.Read(scope.Webhooks)); err != nil {
			return err
		}
		if grant == nil || !configured {
			return grantUnavailable()
		}
		ctx, cancel := context.WithTimeout(c.Context(), providerDeadline)
		defer cancel()
		allowed, err := grant.WebhooksGranted(ctx, cl.OrganizationID())
		if err != nil || ctx.Err() != nil {
			return grantUnavailable()
		}
		if !allowed {
			return apierrors.Forbidden("Webhooks.NotEntitled", "This organization's licence allows no webhook events")
		}
		return next(c, ctx, cl.OrganizationID())
	}
}

func grantUnavailable() error {
	return apierrors.Unavailable("Webhooks.EntitlementVerificationUnavailable", "Webhooks entitlement could not be verified. Please retry.")
}

func providerFailure() error {
	return apierrors.Internal("Svix.CommunicationFailure", "Failed to communicate with webhook service")
}
