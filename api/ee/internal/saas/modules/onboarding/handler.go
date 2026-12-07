package onboarding

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/clerk/clerk-sdk-go/v2"
	"github.com/gofiber/fiber/v3"
	sdk "github.com/kaitencloud/sdk-go"
	svixmodels "github.com/svix/svix-webhooks/go/models"

	"github.com/kaitencloud/kaiten/api/pkg/externalid"
)

type clerkServiceIface interface {
	ensureOrganization(ctx context.Context, orgName string, inst instance, zone sdk.DeploymentZone) (*clerk.Organization, error)
	ensureOwnerAdmin(ctx context.Context, inst instance, orgID string, zone sdk.DeploymentZone) error
	findOwnOrganization(ctx context.Context, inst instance, zone sdk.DeploymentZone) (*clerk.Organization, error)
	deleteOrganization(ctx context.Context, orgID string, zone sdk.DeploymentZone) error
}

type instanceServiceIface interface {
	instanceStillExists(ctx context.Context, inst instance) (bool, error)
	renameInstance(ctx context.Context, inst instance, slug string) error
}

type svixServiceIface interface {
	ensureApplication(ctx context.Context, inst instance, uid string, zone sdk.DeploymentZone) (*svixmodels.ApplicationOut, error)
	deleteApplication(ctx context.Context, uid string, zone sdk.DeploymentZone) error
}

// The two event types this endpoint is subscribed to, named here rather than
// only in the chart because the handler now branches on them: a value that
// drifted from what the Svix endpoint filters on would be a delivery this
// process accepts and silently does nothing with.
const (
	// eventInstanceDeployed fires when an instance HAS a deployment zone --
	// created with one, or on the nil -> zone edge of an update. It is the
	// precondition for onboarding expressed as an event; see
	// docs/INSTANCE_LIFECYCLE.md.
	eventInstanceDeployed = "com.kaiten.instance.v1.deployed"

	// eventInstanceDeleted fires when the instance is deleted.
	eventInstanceDeleted = "com.kaiten.instance.v1.deleted"
)

// zoneResolverIface finds the deployment zone a delivery is about. Resolved
// once per webhook and handed to both services, because both route on it.
type zoneResolverIface interface {
	zoneFor(ctx context.Context, inst instance) (sdk.DeploymentZone, error)
}

type svixVerifierIface interface {
	verify(payload []byte, headers http.Header) error
}

// Handler handles the inbound INSTANCE_CREATED Svix webhook: on a new
// Kaiten instance, it provisions that instance's own Clerk organization
// and Svix application, and renames the instance to the slug that
// organization derives to.
type Handler struct {
	zoneResolver    zoneResolverIface
	clerkService    clerkServiceIface
	instanceService instanceServiceIface
	svixService     svixServiceIface
	svixVerifier    svixVerifierIface
	// checkout provisions from kaiten.sh's anonymous checkouts; nil when this
	// deployment names no zone for their organizations (checkout.go).
	checkout      *checkoutProvisioner
	sweepInterval time.Duration
}

func NewHandler(
	zoneResolver zoneResolverIface,
	clerkService clerkServiceIface,
	instanceService instanceServiceIface,
	svixService svixServiceIface,
	svixVerifier svixVerifierIface,
) *Handler {
	return &Handler{
		zoneResolver:    zoneResolver,
		clerkService:    clerkService,
		instanceService: instanceService,
		svixService:     svixService,
		svixVerifier:    svixVerifier,
	}
}

// HandleWebhook is the Fiber handler for the incoming Svix webhook.
//
// # The sequence, and why it is this one
//
// verify signature → parse → route the zone to a Clerk application → confirm
// the instance still exists → ensure the Clerk organization → derive the
// canonical slug from its id → rename the instance to that slug → ensure the
// Svix application under it → make the owner an org:admin (a member if they
// have an account, invited if not).
//
// The identity chain runs one way only. The fleet creates the instance under
// a placeholder slug, because the value the slug has to hold is derived from a
// Clerk organization that does not exist yet. That organization is anchored on
// the instance id (see clerkService.ensureOrganization), which is the only
// name both sides already share. Its own immutable id is then the identity,
// and externalid.DeriveOrganizationID of it is the slug kaiten's metering and
// this repo's own flag check both name the instance by.
//
// The owner is made an administrator LAST, deliberately. Every step before it
// is what makes the tenant usable — without the rename, every metered write in
// it fails closed — so access granted earlier is a door opened onto a
// half-built room. Doubly so now that an owner with an account becomes a member
// outright: an invitation still had to be accepted, a membership is usable the
// instant it exists.
//
// Every step is convergent and synchronous in the request, so any failure is
// a 5xx and Svix's redelivery schedule is the retry loop. There is no
// background continuation on purpose: a retry that runs the whole sequence
// again is one code path, and a resumable one would be several.
//
// Convergent is not the same as inherently idempotent, and the rename is where
// the difference shows: kaiten's updateInstance is addressed by the slug being
// changed and replaces the whole instance, so instanceService reads first and
// returns without writing when the derived slug already names this instance.
// The placeholder slug the payload carries is load-bearing for that — it is the
// only address a not-yet-renamed instance can be reached by, and it is stable
// across redeliveries because the payload is. It travels there on inst and is
// still never an identity: nothing downstream of the rename is keyed by it.
func (h *Handler) HandleWebhook(c fiber.Ctx) error {
	ctx := c.Context()

	if err := h.svixVerifier.verify(c.Body(), svixHeaders(c)); err != nil {
		slog.WarnContext(ctx, "svix signature verification failed", "error", err)
		return c.Status(fiber.StatusUnauthorized).SendString("invalid signature")
	}

	// The type first: a checkout's data is a session, every other event's an
	// instance.
	var envelope struct {
		Type string          `json:"type"`
		Data json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal(c.Body(), &envelope); err != nil {
		slog.ErrorContext(ctx, "failed to parse webhook payload", "error", err)
		return c.Status(fiber.StatusBadRequest).SendString("invalid payload")
	}
	if envelope.Type == eventCheckoutSessionCompleted {
		return h.provisionCheckout(ctx, c, envelope.Data)
	}

	var payload webhookPayload
	if err := json.Unmarshal(c.Body(), &payload); err != nil {
		slog.ErrorContext(ctx, "failed to parse webhook payload", "error", err)
		return c.Status(fiber.StatusBadRequest).SendString("invalid payload")
	}

	inst := payload.Data

	// The zone, once per delivery, before anything routes on it. Both the
	// Clerk application and the Svix environment are declared on that row, and
	// both branches below need them -- resolving per consumer would be a Core
	// round trip each, which is what it used to be twice over.
	//
	// For a deletion the payload's own zone is what answers: the instance is
	// gone from Core by the time this arrives, so the fallback that re-reads it
	// cannot help. It does not need to -- a delete event carries the zone the
	// instance had.
	zone, err := h.zoneResolver.zoneFor(ctx, inst)
	if err != nil {
		slog.ErrorContext(ctx, "failed to resolve the instance's deployment zone",
			"error", err, "instanceId", inst.ID, "eventType", payload.Type)
		return c.Status(fiber.StatusInternalServerError).SendString("failed to resolve the deployment zone")
	}

	switch payload.Type {
	case eventInstanceDeleted:
		return h.offboard(ctx, c, inst, zone)
	case eventInstanceDeployed:
		return h.onboard(ctx, c, inst, zone)
	default:
		// Accepted, not refused. This endpoint's filter names exactly the two
		// types above, so anything else is a Svix subscription that has drifted
		// from this code -- and a 5xx would make Svix retry an event no version
		// of this handler will ever act on. Said loudly instead, once per
		// delivery, because the fix is a configuration change and nobody will
		// look for it while deliveries appear to succeed.
		slog.WarnContext(ctx, "ignoring an event type this endpoint does not handle",
			"eventType", payload.Type, "instanceId", inst.ID)

		return c.JSON(fiber.Map{"status": "ignored", "eventType": payload.Type})
	}
}

// offboard removes what onboarding created: the Svix application and the Clerk
// organization.
//
// It does NOT delete the kaiten organization, and must not. Deleting the Clerk
// organization makes Clerk emit organization.deleted, which this deployment's
// own incomingwebhooks/clerk module already consumes and acts on. Doing it here
// as well would be a second path to the same state, kept in step by hand.
//
// The order is forced. The Svix application's uid is derived from the Clerk
// organization's id, so the organization has to be read before anything is
// deleted and deleted after everything that was named from it.
func (h *Handler) offboard(ctx context.Context, c fiber.Ctx, inst instance, zone sdk.DeploymentZone) error {
	slog.InfoContext(ctx, "received instance deletion webhook",
		"instanceId", inst.ID, "instanceName", inst.Name, "zoneSlug", inst.DeploymentZoneSlug)

	clerkOrgID, failure, err := h.removeProvisioned(ctx, inst, zone)
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).SendString(failure)
	}
	if clerkOrgID == "" {
		// Nothing was ever created for this instance, or it is already gone.
		// Converged, so this reports success rather than making Svix retry a
		// deletion with nothing left to delete.
		slog.InfoContext(ctx, "nothing to offboard for this instance", "instanceId", inst.ID)

		return c.JSON(fiber.Map{"status": "ok", "instanceId": inst.ID})
	}

	slog.InfoContext(ctx, "offboarding completed", "instanceId", inst.ID, "clerkOrgId", clerkOrgID)

	return c.JSON(fiber.Map{"status": "ok", "instanceId": inst.ID, "clerkOrgId": clerkOrgID})
}

// removeProvisioned deletes the Svix application and the Clerk organization
// onboarding created for inst, if there is one, and returns the organization's
// id ("" when there was nothing to remove). On failure it also returns the
// response body naming the step that failed.
//
// Shared by the two paths that converge an instance onto "gone": a deletion
// event, and a deployed event that arrives for an instance Core no longer holds
// (see discardStale). They must remove exactly the same things, in the same
// order, or one of them leaves behind what the other would have cleaned.
func (h *Handler) removeProvisioned(ctx context.Context, inst instance, zone sdk.DeploymentZone) (string, string, error) {
	org, err := h.clerkService.findOwnOrganization(ctx, inst, zone)
	if err != nil {
		slog.ErrorContext(ctx, "failed to find the instance's Clerk organization", "error", err, "instanceId", inst.ID)
		return "", "failed to find the Clerk organization", err
	}
	if org == nil {
		return "", "", nil
	}

	appUID := externalid.DeriveOrganizationID(org.ID).String()

	if err := h.svixService.deleteApplication(ctx, appUID, zone); err != nil {
		slog.ErrorContext(ctx, "failed to delete the Svix application", "error", err, "instanceId", inst.ID, "appUid", appUID)
		return "", "failed to delete the Svix application", err
	}

	if err := h.clerkService.deleteOrganization(ctx, org.ID, zone); err != nil {
		slog.ErrorContext(ctx, "failed to delete the Clerk organization", "error", err, "instanceId", inst.ID, "clerkOrgId", org.ID)
		return "", "failed to delete the Clerk organization", err
	}

	return org.ID, "", nil
}

// discardStale answers a deployed event for an instance that no longer exists.
//
// It is acknowledged, not refused. The instance is gone, so no retry of this
// delivery can ever onboard it, and a 5xx only buys a day of Svix redeliveries
// that each fail the same way before the message is marked failed.
//
// And it REMOVES what an earlier attempt of the same delivery provisioned. The
// case that motivated this: onboarding failed (Clerk refused to create the
// organization), the instance was deleted, offboarding found nothing to remove,
// and a later retry -- once Clerk accepted -- created the organization for an
// instance that was already gone. Offboarding will never run again for it, so
// this is the only place that organization can be cleaned up.
func (h *Handler) discardStale(ctx context.Context, c fiber.Ctx, inst instance, zone sdk.DeploymentZone) error {
	slog.WarnContext(ctx, "deployed event is for an instance that no longer exists, removing anything onboarding provisioned for it",
		"instanceId", inst.ID, "instanceSlug", inst.Slug, "instanceName", inst.Name)

	clerkOrgID, failure, err := h.removeProvisioned(ctx, inst, zone)
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).SendString(failure)
	}

	slog.InfoContext(ctx, "stale deployed event discarded", "instanceId", inst.ID, "removedClerkOrgId", clerkOrgID)

	response := fiber.Map{"status": "stale", "instanceId": inst.ID}
	if clerkOrgID != "" {
		response["removedClerkOrgId"] = clerkOrgID
	}

	return c.JSON(response)
}

func (h *Handler) onboard(ctx context.Context, c fiber.Ctx, inst instance, zone sdk.DeploymentZone) error {
	sandbox := isSandbox(inst)

	orgName := inst.Name
	if sandbox && !hasDemoSuffix(inst.Name) {
		orgName = inst.Name + " Demo"
	}

	slog.InfoContext(ctx, "received instance creation webhook",
		"eventType", eventInstanceDeployed, "instanceId", inst.ID, "instanceName", inst.Name,
		"orgName", orgName, "zoneSlug", inst.DeploymentZoneSlug, "sandbox", sandbox)

	// Before anything is provisioned, confirm there is still an instance to
	// provision it for. A deployed event can be a redelivery that outlived its
	// instance -- see instanceStillExists and discardStale. Checked first
	// because the next step creates a Clerk organization, and creating one for a
	// deleted instance is precisely the failure this guards against.
	exists, err := h.instanceService.instanceStillExists(ctx, inst)
	if err != nil {
		slog.ErrorContext(ctx, "failed to confirm the instance still exists", "error", err, "instanceId", inst.ID)
		return c.Status(fiber.StatusInternalServerError).SendString("failed to confirm the instance still exists")
	}
	if !exists {
		return h.discardStale(ctx, c, inst, zone)
	}

	org, err := h.clerkService.ensureOrganization(ctx, orgName, inst, zone)
	if err != nil {
		slog.ErrorContext(ctx, "failed to ensure Clerk organization", "error", err, "instanceId", inst.ID)
		return c.Status(fiber.StatusInternalServerError).SendString("failed to ensure Clerk organization")
	}

	// The canonical slug: kaiten's own internal UUID for this organization,
	// derived from the Clerk id exactly the way every other caller derives it
	// (api/pkg/externalid). It is not stored anywhere here — it is a function
	// of the organization id, and a copy would be a second thing to keep true.
	instanceSlug := externalid.DeriveOrganizationID(org.ID).String()

	if err := h.instanceService.renameInstance(ctx, inst, instanceSlug); err != nil {
		slog.ErrorContext(ctx, "failed to rename instance to its derived slug",
			"error", err, "instanceId", inst.ID, "instanceSlug", instanceSlug)
		return c.Status(fiber.StatusInternalServerError).SendString("failed to rename instance")
	}

	app, err := h.svixService.ensureApplication(ctx, inst, instanceSlug, zone)
	if err != nil {
		slog.ErrorContext(ctx, "failed to ensure Svix application", "error", err, "instanceId", inst.ID)
		return c.Status(fiber.StatusInternalServerError).SendString("failed to ensure Svix application")
	}

	if err := h.clerkService.ensureOwnerAdmin(ctx, inst, org.ID, zone); err != nil {
		slog.ErrorContext(ctx, "failed to make the instance owner an organization admin", "error", err, "instanceId", inst.ID)
		return c.Status(fiber.StatusInternalServerError).SendString("failed to grant the instance owner admin access")
	}

	slog.InfoContext(ctx, "onboarding completed",
		"instanceId", inst.ID, "instanceSlug", instanceSlug, "clerkOrgId", org.ID, "svixAppId", app.Id)

	return c.JSON(fiber.Map{
		"status":       "ok",
		"clerkOrgId":   org.ID,
		"svixAppId":    app.Id,
		"instanceSlug": instanceSlug,
	})
}

// provisionCheckout answers a completed checkout: its instance gets the zone of
// a new organization and its invite-only owner, and the deployed event that
// follows onboards it (checkout.go). A failure is a 5xx, so Svix retries; the
// sweep catches whatever Svix gives up on.
func (h *Handler) provisionCheckout(ctx context.Context, c fiber.Ctx, data json.RawMessage) error {
	if h.checkout == nil {
		// Delivered while this deployment names no zone for checkout
		// organizations: a subscription ahead of its configuration. Accepted,
		// as an unknown type is, and said loudly.
		slog.WarnContext(ctx, "ignoring a completed checkout: no zone is configured for its organization (SAAS_API_ONBOARDING_CHECKOUT_ZONE_SLUG)")

		return c.JSON(fiber.Map{"status": "ignored", "eventType": eventCheckoutSessionCompleted})
	}
	event, err := decodeCheckoutSessionEvent(data)
	if err != nil {
		slog.ErrorContext(ctx, "failed to parse a completed checkout", "error", err)
		return c.Status(fiber.StatusBadRequest).SendString("invalid payload")
	}
	outcome, err := h.checkout.provision(ctx, event.SessionID)
	if err != nil {
		slog.ErrorContext(ctx, "failed to provision a completed checkout", "error", err, "sessionId", event.SessionID)
		return c.Status(fiber.StatusInternalServerError).SendString("failed to provision the checkout")
	}

	return c.JSON(fiber.Map{"status": string(outcome), "sessionId": event.SessionID})
}

func hasDemoSuffix(name string) bool {
	return strings.HasSuffix(strings.ToLower(strings.TrimSpace(name)), "demo")
}

func svixHeaders(c fiber.Ctx) http.Header {
	headers := http.Header{}
	headers.Set("svix-id", c.Get("svix-id"))
	headers.Set("svix-timestamp", c.Get("svix-timestamp"))
	headers.Set("svix-signature", c.Get("svix-signature"))
	return headers
}
