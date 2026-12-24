// Package demoactivation lets a customer ask for their demo organization from
// the console's Settings: GET and POST /api/demo/activation.
//
// # What asking does
//
// An organization of Kaiten Cloud is an instance of its customer on the KbK. The
// route creates a second one there, for the same customer and in the same
// deployment zone, on the base licence, marked as a demo. That is all: having a
// zone makes the KbK emit the deployed event that onboards any instance, and
// onboarding creates the organization, names it, renames the instance to the
// organization's id and gives access to the owner and to the person who asked
// (onboarding.DemoMetadata). The demo data comes later, at the first opening.
//
// # One per customer
//
// The customer's demo organization is the instance of theirs marked as a demo,
// whoever made it. Asking again answers that one. Two requests at once are held
// apart twice: by a lock of this deployment's database around the look and the
// creation, and, for a customer with organizations on two deployments, by the
// placeholder slug, which is the customer's, and which the KbK gives once.
//
// # Who may
//
// Any signed-in member of an organization that is not itself a demo. It costs
// their organization nothing and there is one. A machine credential may not:
// nobody would be given access.
//
// # The credential
//
// The dogfooding credential, as for betafeatures: write:instances in Kaiten's
// KbK organization. The customer, the zone and the owner are read from the
// caller's own instance, and nothing in the request names them.
package demoactivation

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	sdk "github.com/kaitencloud/sdk-go"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/kbk"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/onboarding"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/platform/principal"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
)

// Path is under /demo, which an ingress already routes to this service.
const Path = "/demo/activation"

// licenceHorizon is the end date the instance is created with, the one a
// checkout's gets: a demo organization does not expire.
const licenceHorizon = 100 * 365 * 24 * time.Hour

// Instances is what it reads and writes on the control plane: kbk.Instances.
type Instances interface {
	Get(ctx context.Context, slug string) (sdk.Instance, error)
	List(ctx context.Context) ([]sdk.Instance, error)
	Create(ctx context.Context, input sdk.InstanceInput) (sdk.Instance, error)
}

// Lock runs a step for one caller at a time: advisory.Lock.
type Lock interface {
	Try(ctx context.Context, name string, step func(context.Context) error) (bool, error)
}

// State is where the customer's demo organization stands.
type State string

const (
	// StateUnavailable: this organization cannot ask for one. It is a demo
	// itself, or the control plane does not know it.
	StateUnavailable State = "unavailable"
	StateNone        State = "none"
	// StateCreating: it was asked for and is not there yet.
	StateCreating State = "creating"
	StateReady    State = "ready"
)

// Activation is the answer of both routes.
type Activation struct {
	State State  `json:"state" doc:"unavailable, none, creating or ready"`
	Name  string `json:"name,omitempty" doc:"The demo organization's name, once it was asked for"`
	// Elsewhere: it is an organization of another deployment, which this
	// console cannot switch to.
	Elsewhere bool `json:"elsewhere,omitempty" doc:"Whether the demo organization is on another Kaiten deployment than this one"`
}

type Handler struct {
	instances     Instances
	lock          Lock
	baseLicenseID string
}

func NewUseCase(instances Instances, lock Lock, baseLicenseID string) *Handler {
	return &Handler{instances: instances, lock: lock, baseLicenseID: baseLicenseID}
}

// RegisterAPI registers both routes on the authenticated /api group.
func (h *Handler) RegisterAPI(router fiber.Router) {
	router.Get(Path, func(c fiber.Ctx) error {
		activation, err := h.Status(c.Context())
		if err != nil {
			return err
		}
		return c.Status(http.StatusOK).JSON(activation)
	})
	// 202: the organization is created after the answer. GET tells when.
	router.Post(Path, func(c fiber.Ctx) error {
		activation, err := h.Activate(c.Context())
		if err != nil {
			return err
		}
		return c.Status(http.StatusAccepted).JSON(activation)
	})
}

// Status tells where the customer's demo organization stands.
func (h *Handler) Status(ctx context.Context) (*Activation, error) {
	_, own, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	if own == nil || onboarding.IsDemo(*own) {
		return &Activation{State: StateUnavailable}, nil
	}
	demo, err := h.demoOf(ctx, *own)
	if err != nil {
		return nil, unavailable(ctx, "look for the customer's demo instance", err)
	}
	return standing(*own, demo), nil
}

// Activate asks for it, and answers the one there is when there is one.
func (h *Handler) Activate(ctx context.Context) (*Activation, error) {
	p, own, err := h.caller(ctx)
	switch {
	case err != nil:
		return nil, err
	case p.Email == "":
		return nil, kaitenerrors.Forbidden("DemoActivation.PersonRequired", "only a signed-in person can ask for a demo organization")
	case own == nil:
		return nil, kaitenerrors.NotFound("DemoActivation.NotProvisioned", "this organization has no account on Kaiten's control plane yet")
	case onboarding.IsDemo(*own):
		return nil, kaitenerrors.Forbidden("DemoActivation.IsDemo", "this organization is a demo organization already")
	}

	var activation *Activation
	held, err := h.lock.Try(ctx, "demo-activation:"+own.CustomerId, func(ctx context.Context) (err error) {
		activation, err = h.activate(ctx, *own, p.Email)
		return err
	})
	if err != nil {
		return nil, unavailable(ctx, "create the customer's demo instance", err)
	}
	if !held {
		// Another request is creating it at this moment.
		return &Activation{State: StateCreating, Name: onboarding.DemoOrganizationName(own.Name)}, nil
	}
	return activation, nil
}

func (h *Handler) activate(ctx context.Context, own sdk.Instance, requester string) (*Activation, error) {
	demo, err := h.demoOf(ctx, own)
	if err != nil {
		return nil, err
	}
	if demo != nil {
		return standing(own, demo), nil
	}

	now, slug := time.Now().UTC(), placeholderSlug(own.CustomerId)
	created, err := h.instances.Create(ctx, sdk.InstanceInput{
		Name:             onboarding.DemoOrganizationName(own.Name),
		Description:      "Demo organization, asked for from the console",
		CustomerID:       own.CustomerId,
		LicenseID:        h.baseLicenseID,
		DeploymentZoneID: own.DeploymentZoneId,
		Metadata:         onboarding.DemoMetadata(own, requester),
		StartLicenseDate: now,
		EndLicenseDate:   now.Add(licenceHorizon),
		Slug:             &slug,
	})
	if kbk.IsConflict(err) {
		// Another deployment was first.
		if demo, findErr := h.demoOf(ctx, own); findErr == nil && demo != nil {
			return standing(own, demo), nil
		}
	}
	if err != nil {
		return nil, err
	}
	slog.InfoContext(ctx, "demo organization asked for", "customerId", own.CustomerId, "instanceSlug", slug)
	return standing(own, &created), nil
}

// caller is the principal and their organization's own instance, nil when the
// control plane holds none, or one that was never deployed to a zone.
func (h *Handler) caller(ctx context.Context) (*principal.Principal, *sdk.Instance, error) {
	p, ok := principal.FromContext(ctx)
	if !ok {
		return nil, nil, kaitenerrors.Unauthorized("DemoActivation.MissingPrincipal", "no authenticated caller in context")
	}
	// The organization's KbK instance is the one its id names.
	own, err := h.instances.Get(ctx, externalid.DeriveOrganizationID(p.ExternalOrganizationID).String())
	if kbk.IsNotFound(err) || err == nil && own.DeploymentZoneId == nil {
		return p, nil, nil
	}
	if err != nil {
		return nil, nil, unavailable(ctx, "read the organization's instance", err)
	}
	return p, &own, nil
}

// demoOf is the demo instance of own's customer, nil without one. The one in
// own's deployment zone comes first, since its organization is within reach.
//
// The KbK has no way to ask for an instance by its metadata, or for a customer's
// with this credential, so it reads them all, as onboarding does to find one by
// id. This function is what a filter of the KbK's would replace. One that is
// still being created is found by its placeholder slug instead, which spares the
// list to a console that waits for it.
func (h *Handler) demoOf(ctx context.Context, own sdk.Instance) (*sdk.Instance, error) {
	pending, err := h.instances.Get(ctx, placeholderSlug(own.CustomerId))
	if err == nil && isDemoOf(pending, own) {
		return &pending, nil
	}
	if err != nil && !kbk.IsNotFound(err) {
		return nil, err
	}
	all, err := h.instances.List(ctx)
	if err != nil {
		return nil, err
	}
	var found *sdk.Instance
	for i, instance := range all {
		if !isDemoOf(instance, own) {
			continue
		}
		if sameZone(instance, own) {
			return &all[i], nil
		}
		if found == nil {
			found = &all[i]
		}
	}
	return found, nil
}

func isDemoOf(instance, own sdk.Instance) bool {
	return instance.CustomerId == own.CustomerId && onboarding.IsDemo(instance)
}

func sameZone(a, b sdk.Instance) bool {
	return a.DeploymentZoneId != nil && b.DeploymentZoneId != nil && *a.DeploymentZoneId == *b.DeploymentZoneId
}

// placeholderSlug is the instance's name until onboarding gives it its
// organization's id.
func placeholderSlug(customerID string) string { return "demo-" + customerID }

// standing reads what the instance's slug says: a UUID is an organization's id,
// which onboarding gives once the organization exists.
func standing(own sdk.Instance, demo *sdk.Instance) *Activation {
	if demo == nil {
		return &Activation{State: StateNone}
	}
	activation := &Activation{
		State: StateCreating, Name: onboarding.DemoOrganizationName(demo.Name), Elsewhere: !sameZone(*demo, own),
	}
	if demo.Slug != nil {
		if _, err := uuid.Parse(*demo.Slug); err == nil {
			activation.State = StateReady
		}
	}
	return activation
}

func unavailable(ctx context.Context, did string, err error) error {
	var known *kaitenerrors.Error
	if errors.As(err, &known) {
		return err
	}
	slog.ErrorContext(ctx, "demo activation: could not "+did, "error", err)
	return kaitenerrors.Unavailable("DemoActivation.Unavailable", "Kaiten's control plane could not be reached; retry in a moment")
}
