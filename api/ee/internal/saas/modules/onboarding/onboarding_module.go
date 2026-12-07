// Package onboarding provisions a newly created Kaiten instance's own
// SaaS plumbing: a Clerk organization (for that instance's own users to
// sign in with), the instance's canonical slug, and a Svix application (for
// that instance's own outbound webhooks). Ported from kaiten's standalone
// onboarding/ service, now a module on the shared server instead of its own
// process.
//
// Triggered by an inbound Svix-relayed INSTANCE_CREATED webhook — verified
// in-process (svix_verifier.go) rather than at the reverse-proxy layer,
// same as kaiten's former standalone service.
//
// The identity chain the whole module exists to close: the fleet creates the
// instance under a placeholder slug, this module creates the Clerk
// organization anchored on the instance id, and then renames the instance to
// externalid.DeriveOrganizationID(clerk org id) — the value kaiten's metering
// already reports against. The rename goes through kaiten's updateInstance,
// whose body carries an optional slug; because that write is addressed by the
// slug it is changing and replaces the whole instance, the convergence a
// redelivery needs is this module's own get-first check rather than the
// endpoint's. See Handler.HandleWebhook for the ordering and
// instance_service.go for both that dance and why the rename cannot happen any
// earlier.
package onboarding

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/gofiber/fiber/v3"

	"github.com/kaitencloud/kaiten/api/pkg/secretfile"
)

// NewUseCase wires a Handler with all dependencies. It fails rather than
// registering a route that would silently skip signature verification: the
// signing secret at svixSigningSecretPath must already be provisioned
// before this process starts serving traffic — see svix_verifier.go's doc
// comment for why a missing secret can no longer mean "skip the check".
//
// kaitenAPIURL and kbkTokenFile are the Core API this module reads and WRITES.
// They are checked here for the same reason the signing secret is: onboarding
// renames the instance it onboards (see instance_service.go) and reads that
// instance's deployment zone to choose a Clerk application (see routing.go), so
// a module that cannot reach Core would accept every INSTANCE_CREATED and
// half-apply it — a Clerk organization the customer can sign in to, fronting an
// instance whose every metered write fails closed. The credential itself is not
// read here, only its path: the file is re-read per call, and the bootstrap Job
// that writes it is a pre-install hook, so its absence at startup is an
// ordering question rather than a configuration one.
//
// clerkApplicationKeyDir holds one key file per Clerk application. Which
// application an instance's organization goes into is NOT configured here — it
// is declared on the instance's deployment zone, under
// ClerkApplicationMetadataKey, and this directory is the set of applications
// such a declaration is allowed to name.
// CheckoutSettings turns on provisioning from kaiten.sh's anonymous checkout
// (checkout.go). A zero value leaves it off.
type CheckoutSettings struct {
	// ZoneSlug is the KbK deployment zone a checkout organization's instance is
	// given.
	ZoneSlug string
	// CleanupAfter is how long an organization waits for its owner to accept.
	CleanupAfter time.Duration
	// SweepInterval is how often the completed checkouts are reconciled.
	SweepInterval time.Duration
}

func NewUseCase(
	clerkApplicationKeyDir string,
	svixEnvironmentKeyDir string,
	svixSigningSecretPath string,
	kaitenAPIURL string,
	kbkTokenFile string,
	checkout CheckoutSettings,
	local CorePort,
) (*Handler, error) {
	if err := requireSigningSecret(svixSigningSecretPath); err != nil {
		return nil, fmt.Errorf("onboarding module requires a provisioned svix signing secret: %w", err)
	}
	if strings.TrimSpace(kaitenAPIURL) == "" {
		return nil, errors.New("onboarding module requires kaiten's core api url (KAITEN_API_URL)")
	}
	if strings.TrimSpace(kbkTokenFile) == "" {
		return nil, errors.New("onboarding module requires a kbk credential path (SAAS_API_ONBOARDING_KBK_TOKEN_FILE)")
	}
	if strings.TrimSpace(clerkApplicationKeyDir) == "" {
		return nil, errors.New("onboarding module requires a clerk application key directory (SAAS_API_CLERK_APPLICATION_KEY_DIR)")
	}
	if strings.TrimSpace(svixEnvironmentKeyDir) == "" {
		return nil, errors.New("onboarding module requires a svix environment key directory (SAAS_API_SVIX_ENVIRONMENT_KEY_DIR)")
	}

	zoneReader := newCoreZoneReader(kaitenAPIURL, kbkTokenFile)
	instances := newInstanceService(kaitenAPIURL, kbkTokenFile)
	var checkoutPort checkoutCore
	if local != nil {
		zoneReader.core = local
		instances.core = local
		checkoutPort = localCheckout{port: local}
	}
	clerkService := newClerkService(clerkApplicationKeyDir)
	handler := NewHandler(
		newZoneResolver(zoneReader),
		clerkService,
		instances,
		newSvixService(newSvixRouter(svixEnvironmentKeyDir)),
		newSvixVerifier(svixSigningSecretPath),
	)
	if zone := strings.TrimSpace(checkout.ZoneSlug); zone != "" {
		if checkoutPort == nil {
			checkoutPort = newCheckoutCore(kaitenAPIURL, kbkTokenFile)
		}
		handler.checkout = &checkoutProvisioner{
			core: checkoutPort, orgs: clerkService,
			zoneSlug: zone, cleanupAfter: checkout.CleanupAfter, now: time.Now,
		}
		handler.sweepInterval = checkout.SweepInterval
	}

	return handler, nil
}

// RunCheckoutSweep reconciles the completed checkouts every SweepInterval
// until ctx ends: it provisions what a lost delivery left out and removes the
// organizations nobody accepted (checkout.go). It returns at once when
// provisioning from checkouts is off.
func (h *Handler) RunCheckoutSweep(ctx context.Context) {
	if h.checkout == nil {
		return
	}
	checkoutSweeper{provisioner: h.checkout, interval: h.sweepInterval}.run(ctx)
}

// requireSigningSecret confirms secretPath already holds a non-empty
// secret. Called once at startup so a not-yet-provisioned or misconfigured
// secret fails the process immediately instead of leaving the running
// server to fail closed on every request forever (or, before this change,
// fail open — see B-01).
func requireSigningSecret(secretPath string) error {
	secret, err := secretfile.Read(secretPath)
	if err != nil {
		return fmt.Errorf("read %q: %w", secretPath, err)
	}
	if secret == "" {
		return fmt.Errorf("%q is empty", secretPath)
	}
	return nil
}

// RegisterAPI registers POST /onboarding. Deliberately outside the /api
// group (no forwarded-JWT auth — the caller is Svix, not an end user) and
// outside /dapr (this isn't a CDC-outbox event, it's a direct Svix
// delivery) — its own top-level route, same shape kaiten's standalone
// service used, with its own signature verification as the trust boundary.
func (h *Handler) RegisterAPI(router fiber.Router) {
	router.Post("/onboarding", h.HandleWebhook)
}
