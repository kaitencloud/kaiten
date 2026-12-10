package onboarding

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/clerk/clerk-sdk-go/v2"
	sdk "github.com/kaitencloud/sdk-go"
)

// # Provisioning from a checkout
//
// kaiten.sh sells Kaiten through KbK's anonymous checkout (billing spec §18.2
// rule 7): the visitor has no account, the checkout creates a KbK customer, a
// KbK instance and its subscription, and no organization. saas-api builds the
// organization from the completed session.
//
// It does so by finishing what the checkout left out and letting onboarding do
// the rest. The checkout's instance has no deployment zone; giving it the zone
// of a new organization makes KbK emit instance.v1.deployed, and the sequence
// HandleWebhook already runs for every deployed instance creates the Clerk
// organization anchored on it, renames it to the derived slug, creates its Svix
// application and invites its owner. One path, so a checkout organization is
// onboarded exactly as any other, and a redelivery of either event converges.
//
// Three things differ, and all are carried on the instance's metadata:
//
//   - The owner is the checkout's e-mail, and it is only ever INVITED: nobody
//     proved owning that address (§20.7 rule 5), so it is not made a member of
//     anything until it accepts, which verifies it (ownerInviteOnlyMetadataKey).
//   - The organization stays saas-api's to clean up until then: one whose
//     invitation is never accepted is removed after CheckoutCleanupAfter
//     (checkoutSweeper).
//   - The organization sees the console's Plan & usage page
//     (planBillingMetadataKey), where it changes plan.
const (
	// eventCheckoutSessionCompleted is the completion of an anonymous checkout.
	// Every such session on KbK comes from kaiten.sh: its publishable key is the
	// only KbK key with anonymousCheckout on (§18.7 step 8).
	eventCheckoutSessionCompleted = "com.kaiten.checkout_session.v1.completed"

	// ownerInviteOnlyMetadataKey marks an instance whose owner is invited even
	// when the address already has an account in the Clerk application.
	ownerInviteOnlyMetadataKey = "ownerInviteOnly"

	// checkoutSessionMetadataKey names the session an instance was provisioned
	// from: what the sweep recognizes as its own to clean up.
	checkoutSessionMetadataKey = "checkoutSession"

	// planBillingMetadataKey turns on KbK's plan-billing flag for the instance:
	// the console's Plan & usage page, where an organization that started on
	// Starter upgrades to Growth (§17.2 #16). Every organization bought on
	// kaiten.sh is a self-serve customer of KbK, so it always gets the page;
	// left off, the console answers 403 CreatePlanSession.NotEnabled and the
	// upgrade has nowhere to happen.
	planBillingMetadataKey = "planBilling"

	checkoutStatusCompleted = "COMPLETED"
)

// checkoutSessionEvent is the payload of checkout_session.v1.completed, the
// members this module reads.
type checkoutSessionEvent struct {
	SessionID string `json:"sessionId"`
}

// CheckoutSession is a session as GET /checkout-sessions answers it (§13.18),
// the members this module reads. instanceSlug is the instance's slug NOW: the
// event carries the one at completion, which the rename then changes.
type CheckoutSession struct {
	SessionID    string     `json:"sessionId"`
	Status       string     `json:"status"`
	Email        string     `json:"email"`
	CustomerSlug *string    `json:"customerSlug"`
	InstanceSlug *string    `json:"instanceSlug"`
	CompletedAt  *time.Time `json:"completedAt"`
}

type checkoutSession = CheckoutSession

// errCoreNotFound is a KbK read that found nothing.
var errCoreNotFound = errors.New("not found on kbk")

// checkoutCore is what provisioning from a checkout reads and writes on KbK,
// with the onboarding writer's credential.
type checkoutCore interface {
	checkoutSession(ctx context.Context, sessionID string) (checkoutSession, error)
	completedCheckoutSessions(ctx context.Context) ([]checkoutSession, error)
	instance(ctx context.Context, slug string) (sdk.Instance, error)
	zone(ctx context.Context, slug string) (sdk.DeploymentZone, error)
	updateInstance(ctx context.Context, slug string, input sdk.InstanceInput) error
	// cancelSubscription cancels the instance's subscription at once; one
	// already canceled, or none, is not an error.
	cancelSubscription(ctx context.Context, instanceSlug string) error
	// deleteInstance and deleteCustomer treat "already gone" as done.
	deleteInstance(ctx context.Context, slug string) error
	deleteCustomer(ctx context.Context, slug string) error
}

// checkoutOrganizations is the Clerk side the sweep reads: the organization
// onboarding created for an instance, and whether anybody belongs to it.
type checkoutOrganizations interface {
	findOwnOrganization(ctx context.Context, inst instance, zone sdk.DeploymentZone) (*clerk.Organization, error)
	hasMembers(ctx context.Context, orgID string, zone sdk.DeploymentZone) (bool, error)
}

// checkoutProvisioner gives a completed checkout's instance its zone and its
// owner, and removes what an owner never accepted.
type checkoutProvisioner struct {
	core         checkoutCore
	orgs         checkoutOrganizations
	zoneSlug     string
	cleanupAfter time.Duration
	now          func() time.Time
}

// provisionOutcome says what a provisioning call did, for the response and the
// logs.
type provisionOutcome string

const (
	provisionDone         provisionOutcome = "provisioned"
	provisionAlready      provisionOutcome = "already-provisioned"
	provisionGone         provisionOutcome = "gone"
	provisionNotCompleted provisionOutcome = "not-completed"
)

// provision gives the session's instance the zone of a new organization and
// the checkout e-mail as its invite-only owner. Convergent: an instance that
// has a zone already is left as it is -- onboarding took it from there, or an
// operator placed it on purpose -- and a session or instance that no longer
// exists has nothing left to provision.
func (p *checkoutProvisioner) provision(ctx context.Context, sessionID string) (provisionOutcome, error) {
	session, err := p.core.checkoutSession(ctx, sessionID)
	if errors.Is(err, errCoreNotFound) {
		return provisionGone, nil
	}
	if err != nil {
		return "", fmt.Errorf("read checkout session %s: %w", sessionID, err)
	}
	if session.Status != checkoutStatusCompleted || session.InstanceSlug == nil {
		return provisionNotCompleted, nil
	}

	inst, err := p.core.instance(ctx, *session.InstanceSlug)
	if errors.Is(err, errCoreNotFound) {
		return provisionGone, nil
	}
	if err != nil {
		return "", fmt.Errorf("read instance %s of checkout session %s: %w", *session.InstanceSlug, sessionID, err)
	}
	if inst.DeploymentZoneId != nil {
		return provisionAlready, nil
	}

	zone, err := p.core.zone(ctx, p.zoneSlug)
	if err != nil {
		return "", fmt.Errorf("read deployment zone %q for new organizations: %w", p.zoneSlug, err)
	}

	input := instanceInputFrom(inst)
	input.DeploymentZoneID = zone.Id
	metadata := map[string]any{}
	for key, value := range input.Metadata {
		metadata[key] = value
	}
	metadata[ownerMetadataKey] = session.Email
	metadata[ownerInviteOnlyMetadataKey] = true
	metadata[checkoutSessionMetadataKey] = session.SessionID
	metadata[planBillingMetadataKey] = true
	input.Metadata = metadata

	slug := derefString(inst.Slug)
	if err := p.core.updateInstance(ctx, slug, input); err != nil {
		return "", fmt.Errorf("give instance %s of checkout session %s its zone: %w", slug, sessionID, err)
	}

	slog.InfoContext(ctx, "checkout provisioned: its instance has the zone of a new organization, onboarding follows",
		"sessionId", sessionID, "instanceSlug", slug, "zoneSlug", p.zoneSlug)

	return provisionDone, nil
}

// sweep reconciles every completed checkout once: an instance still without a
// zone -- a delivery Svix gave up on -- is provisioned, and an organization
// nobody accepted within cleanupAfter is removed. Each step is convergent, so
// two replicas sweeping at once repeat each other's work and nothing else.
func (p *checkoutProvisioner) sweep(ctx context.Context) error {
	sessions, err := p.core.completedCheckoutSessions(ctx)
	if err != nil {
		return fmt.Errorf("list completed checkout sessions: %w", err)
	}

	var failed int
	for _, session := range sessions {
		if err := ctx.Err(); err != nil {
			return err
		}
		if err := p.reconcile(ctx, session); err != nil {
			failed++
			slog.ErrorContext(ctx, "checkout sweep: a session could not be reconciled",
				"sessionId", session.SessionID, "error", err)
		}
	}
	if failed > 0 {
		return fmt.Errorf("checkout sweep: %d of %d sessions not reconciled", failed, len(sessions))
	}

	return nil
}

func (p *checkoutProvisioner) reconcile(ctx context.Context, session checkoutSession) error {
	if session.InstanceSlug == nil {
		return nil
	}
	inst, err := p.core.instance(ctx, *session.InstanceSlug)
	if errors.Is(err, errCoreNotFound) {
		return nil // removed already
	}
	if err != nil {
		return err
	}
	if inst.DeploymentZoneId == nil {
		_, err := p.provision(ctx, session.SessionID)
		return err
	}
	if !provisionedFrom(inst, session.SessionID) {
		return nil // placed by hand, or by something else: not this sweep's
	}
	if session.CompletedAt == nil || p.now().Sub(*session.CompletedAt) < p.cleanupAfter {
		return nil
	}

	zone, err := p.core.zone(ctx, derefString(inst.DeploymentZoneSlug))
	if err != nil {
		return fmt.Errorf("read the zone of instance %s: %w", derefString(inst.Slug), err)
	}
	org, err := p.orgs.findOwnOrganization(ctx, instanceFromSDK(inst), zone)
	if err != nil {
		return fmt.Errorf("find the organization of instance %s: %w", derefString(inst.Slug), err)
	}
	if org == nil {
		// Onboarding has not run for it yet: there is nothing accepted or
		// refused to judge, and the next sweep looks again.
		return nil
	}
	accepted, err := p.orgs.hasMembers(ctx, org.ID, zone)
	if err != nil {
		return fmt.Errorf("read the members of organization %s: %w", org.ID, err)
	}
	if accepted {
		return nil
	}

	return p.remove(ctx, session, inst, org.ID)
}

// remove takes back what a checkout created for an owner who never accepted:
// the subscription (canceled at once, DeleteInstance.BillingActive refuses a
// live one), the instance -- whose instance.v1.deleted makes onboarding's
// offboarding remove the Svix application and the Clerk organization, the one
// path that removes a tenant -- and the customer.
func (p *checkoutProvisioner) remove(ctx context.Context, session checkoutSession, inst sdk.Instance, orgID string) error {
	slug := derefString(inst.Slug)
	slog.InfoContext(ctx, "checkout sweep: the owner never accepted, removing what the checkout created",
		"sessionId", session.SessionID, "instanceSlug", slug, "clerkOrgId", orgID)

	if err := p.core.cancelSubscription(ctx, slug); err != nil {
		return fmt.Errorf("cancel the subscription of instance %s: %w", slug, err)
	}
	if err := p.core.deleteInstance(ctx, slug); err != nil {
		return fmt.Errorf("delete instance %s: %w", slug, err)
	}
	if session.CustomerSlug != nil {
		if err := p.core.deleteCustomer(ctx, *session.CustomerSlug); err != nil {
			return fmt.Errorf("delete customer %s: %w", *session.CustomerSlug, err)
		}
	}

	return nil
}

// provisionedFrom tells whether inst was provisioned from that session.
func provisionedFrom(inst sdk.Instance, sessionID string) bool {
	if inst.Metadata == nil {
		return false
	}
	value, _ := (*inst.Metadata)[checkoutSessionMetadataKey].(string)
	return value == sessionID
}

// ownerInviteOnly tells whether the instance's owner is only ever invited.
func ownerInviteOnly(inst instance) bool {
	value, _ := inst.Metadata[ownerInviteOnlyMetadataKey].(bool)
	return value
}

// instanceFromSDK is an instance as Core reads it, in the shape a webhook
// payload carries: what the Clerk side keys an organization on.
func instanceFromSDK(inst sdk.Instance) instance {
	out := instance{
		ID:                 derefString(inst.Id),
		Slug:               derefString(inst.Slug),
		Name:               inst.Name,
		CustomerID:         inst.CustomerId,
		LicenseID:          inst.LicenseId,
		DeploymentZoneID:   inst.DeploymentZoneId,
		DeploymentZoneSlug: derefString(inst.DeploymentZoneSlug),
	}
	if inst.Metadata != nil {
		out.Metadata = *inst.Metadata
	}
	return out
}

// checkoutSweeper runs the sweep every interval until its context ends.
type checkoutSweeper struct {
	provisioner *checkoutProvisioner
	interval    time.Duration
}

// run sweeps once at start, so a restart catches up at once, then every
// interval.
func (s checkoutSweeper) run(ctx context.Context) {
	if s.interval <= 0 {
		return
	}
	ticker := time.NewTicker(s.interval)
	defer ticker.Stop()
	for {
		if err := s.provisioner.sweep(ctx); err != nil && ctx.Err() == nil {
			slog.ErrorContext(ctx, "checkout sweep failed", "error", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

// decodeCheckoutSessionEvent reads the session id of a delivery.
func decodeCheckoutSessionEvent(data json.RawMessage) (checkoutSessionEvent, error) {
	var event checkoutSessionEvent
	if err := json.Unmarshal(data, &event); err != nil {
		return event, err
	}
	if event.SessionID == "" {
		return event, errors.New("the event names no sessionId")
	}
	return event, nil
}
