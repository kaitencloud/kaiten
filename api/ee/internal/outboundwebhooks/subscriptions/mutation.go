package subscriptions

import (
	"context"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/ee/internal/outboundwebhooks/delivery"
	"github.com/kaitencloud/kaiten/api/internal/platform/auth"
	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
)

const (
	mutationRequestDeadline = 20 * time.Second
	maxMutationBody         = 128 * 1024
	maxMutationURL          = 4096
	maxMutationEventTypes   = 256
	maxMutationEventType    = 255
)

var mutationEventType = regexp.MustCompile(`^com\.kaiten\.[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*\.v[1-9][0-9]*\.[a-z][a-z0-9_]*$`)

// Mutations is the unpublished, one-effect subset of webhook management.
// The Core resolvers reload user or organization-token grants from storage.
// Neither a discovery grant nor a scope from the request principal authorizes
// a write. Do not compose a serving dependency set until the gates in
// mutations.md are satisfied.
type Mutations struct {
	Users     auth.UserAuthorizationResolver
	Tokens    auth.TokenAuthorizationResolver
	Bindings  MutationBindings
	Authority delivery.Authority
	Provider  MutationProvider
	Journal   MutationJournal
	now       func() time.Time // nil uses the real clock
}

type mutationInput struct {
	URL        string   `json:"url"`
	EventTypes []string `json:"eventTypes"`
}

// RegisterMutations describes the legacy routes on Core's authenticated tenant
// group. It is intentionally not called by serving composition.
func RegisterMutations(tenant fiber.Router, m Mutations) {
	tenant.Post("/webhooks", m.handle(EndpointCreate, "CreateWebhook."))
	tenant.Put("/webhooks/:webhookId", m.handle(EndpointPatch, "UpdateWebhook."))
	tenant.Delete("/webhooks/:webhookId", m.handle(EndpointDelete, "DeleteWebhook."))
}

func (m Mutations) handle(effect delivery.Effect, code string) fiber.Handler {
	return func(c fiber.Ctx) error {
		c.Set(fiber.HeaderCacheControl, "no-store")
		p, err := readMutationActor(c.Context())
		if err != nil {
			return err
		}
		// Don't propagate the Core principal, bearer, or an ambient transaction
		// into a distinct store or any provider/KbK call.
		ctx, cancel := context.WithTimeout(targetContext{c.Context()}, mutationRequestDeadline)
		defer cancel()
		if err := m.authorizeActor(ctx, p); err != nil {
			return err
		}
		if m.Bindings == nil || m.Authority == nil || m.Provider == nil || m.Journal == nil {
			return mutationUnavailable()
		}
		app, err := m.application(ctx, p.org)
		if err != nil {
			return err
		}
		// The legacy entitlement middleware hid endpoint existence as well
		// as writes. Discard this preflight decision; it never starts an effect.
		if _, err := m.admitMutation(ctx, app, effect); err != nil {
			return err
		}

		var in mutationInput
		if effect != EndpointDelete {
			if encoding := c.Get(fiber.HeaderContentEncoding); encoding != "" && !strings.EqualFold(encoding, "identity") {
				return apierrors.Validation(code+"InvalidBody", "request compression is not supported")
			}
			if len(c.BodyRaw()) > maxMutationBody {
				return apierrors.Validation(code+"InvalidBody", "request body is too large")
			}
			if err := c.Bind().Body(&in); err != nil {
				return apierrors.Validation(code+"InvalidBody", "invalid request body")
			}
		}
		id := c.Params("webhookId")
		if effect != EndpointCreate && !endpointID.MatchString(id) {
			return apierrors.Validation(code+"InvalidWebhookID", "webhookId must be a webhook id, such as ep_2abc")
		}
		if effect != EndpointDelete {
			if err := in.validate(effect, code); err != nil {
				return err
			}
		}

		ep, err := m.runMutation(ctx, p, app, effect, id, in)
		if err != nil {
			return err
		}
		switch effect {
		case EndpointCreate:
			return c.Status(http.StatusCreated).JSON(project(ep))
		case EndpointPatch:
			return c.JSON(project(ep))
		default:
			return c.SendStatus(http.StatusNoContent)
		}
	}
}

func (in mutationInput) validate(effect delivery.Effect, code string) error {
	if in.URL == "" {
		return apierrors.Validation(code+"MissingURL", "url is required")
	}
	if effect == EndpointCreate && len(in.EventTypes) == 0 {
		return apierrors.Validation(code+"MissingEventTypes", "eventTypes is required")
	}
	if len(in.URL) > maxMutationURL {
		return apierrors.Validation(code+"InvalidBody", "url is too long")
	}
	if len(in.EventTypes) > maxMutationEventTypes {
		return apierrors.Validation(code+"InvalidEventTypes", "too many eventTypes")
	}
	for _, typ := range in.EventTypes {
		if len(typ) > maxMutationEventType || !mutationEventType.MatchString(typ) {
			return apierrors.Validation(code+"InvalidEventTypes", "eventTypes must be event types as the Kaiten API publishes them, e.g. com.kaiten.license.v1.created")
		}
	}
	return nil
}

// This is the exact legacy raw-URL classifier, not a host or URL validator.
// The provider retains destination validation. Don't normalize or fetch URLs.
func mutationChatURL(raw string) bool {
	return strings.Contains(raw, "hooks.slack.com/services/") || strings.Contains(raw, "chat.googleapis.com/v1/spaces/")
}

type mutationActor struct {
	org, user, token     uuid.UUID
	subject, externalOrg string
}

func readMutationActor(ctx context.Context) (mutationActor, error) {
	p, ok := principal.FromContext(ctx)
	if !ok || p == nil {
		return mutationActor{}, apierrors.Unauthorized("Webhooks.MissingPrincipal", "no authenticated caller in context")
	}
	if p.Kind != principal.KindOrganization {
		return mutationActor{}, apierrors.Forbidden(principal.ErrCodeWrongCredentialKind, principal.ErrMsgWrongCredentialKind)
	}
	subject, org := p.Provisioning.Subject, p.Provisioning.ExternalOrganizationID
	if strings.TrimSpace(subject) == "" || strings.TrimSpace(org) == "" || p.UserID == uuid.Nil ||
		p.OrganizationID != externalid.DeriveOrganizationID(org) ||
		(p.OrganizationTokenID == uuid.Nil && strings.HasPrefix(subject, "system:")) {
		return mutationActor{}, apierrors.Unauthorized("Webhooks.MissingPrincipal", "no authenticated caller in context")
	}
	return mutationActor{p.OrganizationID, p.UserID, p.OrganizationTokenID, subject, org}, nil
}

func (m Mutations) authorizeActor(ctx context.Context, p mutationActor) error {
	ctx, cancel := context.WithTimeout(ctx, providerDeadline)
	defer cancel()
	var grants []string
	var err error
	if p.token != uuid.Nil {
		if m.Tokens == nil {
			return mutationUnavailable()
		}
		var user, org uuid.UUID
		user, org, grants, err = m.Tokens.Resolve(ctx, p.token, p.subject, p.externalOrg)
		if err == nil && (user != p.user || org != p.org) {
			return apierrors.Unauthorized("Auth.InvalidToken", "Invalid internal credential identity")
		}
	} else {
		if m.Users == nil {
			return mutationUnavailable()
		}
		grants, err = m.Users.Resolve(ctx, p.org, p.user)
	}
	if ctx.Err() != nil {
		return mutationUnavailable()
	}
	switch {
	case apierrors.IsUnauthorized(err), apierrors.IsForbidden(err):
		return err // typed Core credential/membership refusal
	case err != nil:
		return mutationUnavailable()
	case !scope.HasScope(grants, scope.Write(scope.Webhooks)):
		return apierrors.Forbidden("RequireScope.MissingScope", "missing required scope: write:webhooks")
	default:
		return nil
	}
}
