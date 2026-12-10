package onboarding

import (
	"context"
	"net/http"

	sdk "github.com/kaitencloud/sdk-go"

	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// CorePort is the authenticated Core operations onboarding needs. The local
// adapter uses the onboarding credential, not the callback's context identity.
type CorePort interface {
	instanceOperations
	GetDeploymentZone(context.Context, string) (sdk.DeploymentZone, error)
	GetCheckoutSession(context.Context, string) (CheckoutSession, error)
	ListCompletedCheckoutSessions(context.Context) ([]CheckoutSession, error)
	CancelSubscription(context.Context, string) error
	DeleteInstance(context.Context, string) error
	DeleteCustomer(context.Context, string) error
}

type instanceOperations interface {
	GetInstance(context.Context, string) (sdk.Instance, error)
	ListInstances(context.Context) ([]sdk.Instance, error)
	UpdateInstance(context.Context, string, sdk.InstanceInput) error
}

type localCheckout struct{ port CorePort }

func (c localCheckout) checkoutSession(ctx context.Context, id string) (checkoutSession, error) {
	session, err := c.port.GetCheckoutSession(ctx, id)
	return session, checkoutNotFound(err)
}

func (c localCheckout) completedCheckoutSessions(ctx context.Context) ([]checkoutSession, error) {
	return c.port.ListCompletedCheckoutSessions(ctx)
}

func (c localCheckout) instance(ctx context.Context, slug string) (sdk.Instance, error) {
	inst, err := c.port.GetInstance(ctx, slug)
	return inst, checkoutNotFound(err)
}

func (c localCheckout) zone(ctx context.Context, slug string) (sdk.DeploymentZone, error) {
	return c.port.GetDeploymentZone(ctx, slug)
}

func (c localCheckout) updateInstance(ctx context.Context, slug string, input sdk.InstanceInput) error {
	return c.port.UpdateInstance(ctx, slug, input)
}

func (c localCheckout) cancelSubscription(ctx context.Context, slug string) error {
	err := c.port.CancelSubscription(ctx, slug)
	if isCoreNotFound(err) || coreStatusIs(err, http.StatusConflict) && apierrors.GetCode(err) == "CancelSubscription.NotActive" {
		return nil
	}
	return err
}

func (c localCheckout) deleteInstance(ctx context.Context, slug string) error {
	return alreadyGone(c.port.DeleteInstance(ctx, slug))
}

func (c localCheckout) deleteCustomer(ctx context.Context, slug string) error {
	return alreadyGone(c.port.DeleteCustomer(ctx, slug))
}

func checkoutNotFound(err error) error {
	if isCoreNotFound(err) {
		return errCoreNotFound
	}
	return err
}

func alreadyGone(err error) error {
	if isCoreNotFound(err) {
		return nil
	}
	return err
}
