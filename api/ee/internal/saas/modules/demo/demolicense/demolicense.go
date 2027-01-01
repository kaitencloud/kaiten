// Package demolicense keeps the licence of a demo organization in step with its
// demo data, on the control plane: the demo licence, sized for the dataset,
// while the data is there, and the base one, the free plan, otherwise.
//
// Both are named by this deployment's configuration. It moves an instance from
// one of the two to the other and from nowhere else: an organization on any
// other licence, because it bought one or because somebody chose it, stays
// there whatever happens to its demo data.
package demolicense

import (
	"context"
	"log/slog"
	"strings"

	"github.com/google/uuid"
	sdk "github.com/kaitencloud/sdk-go"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/kbk"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/onboarding"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// Instances is what it reads and writes on the control plane: kbk.Instances.
type Instances interface {
	Get(ctx context.Context, slug string) (sdk.Instance, error)
	Update(ctx context.Context, slug string, input sdk.InstanceInput) error
}

// Licenses are the ids of the two, which is how Core names one on an instance.
type Licenses struct{ Base, Demo string }

// Standing is which of the two an organization is on.
type Standing int

const (
	// Other is any licence but these two: not this package's to change.
	Other Standing = iota
	Base
	Demo
)

// Keeper moves an organization's instance between the two. A nil Keeper is a
// deployment that names none: every organization stands elsewhere, and nothing
// is read or moved.
type Keeper struct {
	instances Instances
	licenses  Licenses
	// changed is told of an organization whose licence moved, so that no answer
	// this process keeps about the former one outlives it. Nil where Core runs
	// in another process, which keeps its answers for a minute at most.
	changed func(uuid.UUID)
}

func New(instances Instances, licenses Licenses, changed func(uuid.UUID)) *Keeper {
	if changed == nil {
		changed = func(uuid.UUID) {}
	}
	return &Keeper{instances: instances, licenses: licenses, changed: changed}
}

// Standing reads where the organization stands.
func (k *Keeper) Standing(ctx context.Context, organizationID uuid.UUID) (Standing, error) {
	if k == nil {
		return Other, nil
	}
	_, standing, err := k.read(ctx, organizationID)
	return standing, err
}

// Use puts the organization on the licence wanted names, Base or Demo, when it
// is on the other one. It counts on nobody else writing the instance meanwhile:
// the control plane replaces it whole.
func (k *Keeper) Use(ctx context.Context, organizationID uuid.UUID, wanted Standing) error {
	if k == nil {
		return nil
	}
	instance, standing, err := k.read(ctx, organizationID)
	if err != nil || standing == Other {
		return err
	}
	// Told even when there is nothing to move: another process may just have.
	// And even when the move failed, its answer being the only thing known lost.
	defer k.changed(organizationID)
	if standing == wanted {
		return nil
	}

	input := kbk.InputFrom(instance)
	input.LicenseID = k.licenses.Base
	if wanted == Demo {
		input.LicenseID = k.licenses.Demo
	}
	if err := k.instances.Update(ctx, organizationID.String(), input); err != nil {
		return unavailable(ctx, organizationID, "move", err)
	}
	slog.InfoContext(ctx, "demo organization moved to another licence",
		"organizationId", organizationID, "licenseId", input.LicenseID)
	return nil
}

// AskedFor reports whether the organization is a demo its customer asked for,
// rather than one made by hand.
func (k *Keeper) AskedFor(ctx context.Context, organizationID uuid.UUID) (bool, error) {
	if k == nil {
		return false, nil
	}
	instance, _, err := k.read(ctx, organizationID)
	return err == nil && onboarding.IsActivatedDemo(instance), err
}

func (k *Keeper) read(ctx context.Context, organizationID uuid.UUID) (sdk.Instance, Standing, error) {
	// The organization's KbK instance is the one its id names.
	instance, err := k.instances.Get(ctx, organizationID.String())
	if err != nil {
		return sdk.Instance{}, Other, unavailable(ctx, organizationID, "read", err)
	}
	switch {
	case strings.EqualFold(instance.LicenseId, k.licenses.Base):
		return instance, Base, nil
	case strings.EqualFold(instance.LicenseId, k.licenses.Demo):
		return instance, Demo, nil
	default:
		return instance, Other, nil
	}
}

// unavailable is the one failure there is for whoever asked for the demo data.
// The control plane's own answer goes to the log and not into the error: a 403
// or a 409 of its would read as this person's, or this organization's.
func unavailable(ctx context.Context, organizationID uuid.UUID, did string, err error) error {
	slog.ErrorContext(ctx, "demo licence: could not "+did+" the organization's KbK instance",
		"organizationId", organizationID, "error", err)
	return apierrors.Unavailable("Demo.LicenseUnavailable", "the organization's licence could not be read or changed; retry in a moment")
}
