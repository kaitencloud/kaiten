// Package onboardingadapter binds vendor onboarding to the scoped Core facade.
package onboardingadapter

import (
	"context"
	"strings"
	"time"

	"github.com/google/uuid"
	sdk "github.com/kaitencloud/sdk-go"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/onboarding"
	"github.com/kaitencloud/kaiten/api/internal/kaiten"
	"github.com/kaitencloud/kaiten/api/internal/modules/billing/cancelsubscription"
	instances "github.com/kaitencloud/kaiten/api/internal/modules/instances/schema"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/updateinstance"
	"github.com/kaitencloud/kaiten/api/internal/modules/publicsdk/checkout"
	"github.com/kaitencloud/kaiten/api/internal/modules/publicsdk/listcheckoutsessions"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/secretfile"
)

type Adapter struct {
	facade    func() *kaiten.Kaiten
	resolve   func(context.Context, string) (caller.OrganizationCaller, error)
	tokenFile string
}

func New(facade func() *kaiten.Kaiten, resolve func(context.Context, string) (caller.OrganizationCaller, error), tokenFile string) Adapter {
	return Adapter{facade: facade, resolve: resolve, tokenFile: strings.TrimSpace(tokenFile)}
}

var _ onboarding.CorePort = Adapter{}

// Read the existing credential every time, including when advancing a page.
// The facade sees the resolved caller exactly as it would over HTTP.
func call[T any](ctx context.Context, a Adapter, run func(context.Context, *kaiten.Kaiten, caller.OrganizationCaller) (T, error)) (T, error) {
	var zero T
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	token, err := secretfile.Read(a.tokenFile)
	if err != nil || token == "" {
		return zero, apierrors.Unavailable("Onboarding.CredentialUnavailable", "onboarding credential is missing or unreadable")
	}
	cl, err := a.resolve(ctx, token)
	if err != nil {
		return zero, err
	}
	core := a.facade()
	if core == nil {
		return zero, apierrors.Unavailable("Onboarding.CoreUnavailable", "Core is not ready")
	}
	return run(ctx, core, cl)
}

func (a Adapter) GetInstance(ctx context.Context, slug string) (sdk.Instance, error) {
	return call(ctx, a, func(ctx context.Context, core *kaiten.Kaiten, cl caller.OrganizationCaller) (sdk.Instance, error) {
		v, err := core.Instances().Get(ctx, cl, slug)
		if err != nil {
			return sdk.Instance{}, err
		}
		return instance(v), nil
	})
}

func (a Adapter) ListInstances(ctx context.Context) ([]sdk.Instance, error) {
	var out []sdk.Instance
	var cursor *string
	for {
		next, err := call(ctx, a, func(ctx context.Context, core *kaiten.Kaiten, cl caller.OrganizationCaller) (*string, error) {
			page, err := core.Instances().List(ctx, cl, 200, cursor)
			if err != nil {
				return nil, err
			}
			for _, item := range page.Items {
				out = append(out, instance(item))
			}
			return page.NextCursor, nil
		})
		if err != nil {
			return nil, err
		}
		if next == nil || *next == "" {
			return out, nil
		}
		cursor = next
	}
}

func (a Adapter) UpdateInstance(ctx context.Context, slug string, input sdk.InstanceInput) error {
	_, err := call(ctx, a, func(ctx context.Context, core *kaiten.Kaiten, cl caller.OrganizationCaller) (*instances.Instance, error) {
		customer, err := uuid.Parse(input.CustomerID)
		if err != nil {
			return nil, apierrors.Validation("Onboarding.InvalidCustomer", "invalid instance customer identifier")
		}
		license, err := uuid.Parse(input.LicenseID)
		if err != nil {
			return nil, apierrors.Validation("Onboarding.InvalidLicense", "invalid instance license identifier")
		}
		var zone *uuid.UUID
		if input.DeploymentZoneID != nil {
			id, err := uuid.Parse(*input.DeploymentZoneID)
			if err != nil {
				return nil, apierrors.Validation("Onboarding.InvalidZone", "invalid instance deployment zone identifier")
			}
			zone = &id
		}
		return core.Instances().Update(ctx, cl, slug, &updateinstance.Command{
			Name: input.Name, Description: input.Description, CustomerID: customer, LicenseID: license,
			DeploymentZoneID: zone, StartLicenseDate: input.StartLicenseDate, EndLicenseDate: input.EndLicenseDate,
			Metadata: input.Metadata, Slug: input.Slug,
		})
	})
	return err
}

func (a Adapter) GetDeploymentZone(ctx context.Context, slug string) (sdk.DeploymentZone, error) {
	return call(ctx, a, func(ctx context.Context, core *kaiten.Kaiten, cl caller.OrganizationCaller) (sdk.DeploymentZone, error) {
		zone, err := core.DeploymentZones().Get(ctx, cl, slug)
		if err != nil {
			return sdk.DeploymentZone{}, err
		}
		return sdk.DeploymentZone{
			Id: new(zone.ID.String()), Slug: &zone.Slug, Name: zone.Name,
			Description: zone.Description, Type: zone.Type, Metadata: &zone.Metadata,
		}, nil
	})
}

func (a Adapter) GetCheckoutSession(ctx context.Context, sessionID string) (onboarding.CheckoutSession, error) {
	return call(ctx, a, func(ctx context.Context, core *kaiten.Kaiten, cl caller.OrganizationCaller) (onboarding.CheckoutSession, error) {
		id, err := uuid.Parse(sessionID)
		if err != nil {
			return onboarding.CheckoutSession{}, apierrors.Validation("Onboarding.InvalidCheckout", "invalid checkout session identifier")
		}
		session, err := core.PublicSDK().GetCheckoutSessionAdmin(ctx, cl, id)
		if err != nil {
			return onboarding.CheckoutSession{}, err
		}
		return checkoutSession(*session), nil
	})
}

func (a Adapter) ListCompletedCheckoutSessions(ctx context.Context) ([]onboarding.CheckoutSession, error) {
	var out []onboarding.CheckoutSession
	query := listcheckoutsessions.Query{Statuses: []string{"COMPLETED"}, Limit: 200}
	for {
		next, err := call(ctx, a, func(ctx context.Context, core *kaiten.Kaiten, cl caller.OrganizationCaller) (*string, error) {
			page, err := core.PublicSDK().ListCheckoutSessions(ctx, cl, query)
			if err != nil {
				return nil, err
			}
			for _, item := range page.Items {
				out = append(out, checkoutSession(item))
			}
			return page.NextCursor, nil
		})
		if err != nil {
			return nil, err
		}
		if next == nil || *next == "" {
			return out, nil
		}
		query.Cursor = *next
	}
}

func (a Adapter) CancelSubscription(ctx context.Context, slug string) error {
	_, err := call(ctx, a, func(ctx context.Context, core *kaiten.Kaiten, cl caller.OrganizationCaller) (*cancelsubscription.CanceledSubscription, error) {
		return core.Billing().CancelSubscription(ctx, cl, slug, cancelsubscription.ModeImmediate, nil)
	})
	return err
}

func (a Adapter) DeleteInstance(ctx context.Context, slug string) error {
	_, err := call(ctx, a, func(ctx context.Context, core *kaiten.Kaiten, cl caller.OrganizationCaller) (struct{}, error) {
		return struct{}{}, core.Instances().Delete(ctx, cl, slug)
	})
	return err
}

func (a Adapter) DeleteCustomer(ctx context.Context, slug string) error {
	_, err := call(ctx, a, func(ctx context.Context, core *kaiten.Kaiten, cl caller.OrganizationCaller) (struct{}, error) {
		return struct{}{}, core.Customers().Delete(ctx, cl, slug)
	})
	return err
}

func instance(v *instances.Instance) sdk.Instance {
	var zone *string
	if v.DeploymentZoneID != nil {
		zone = new(v.DeploymentZoneID.String())
	}
	return sdk.Instance{
		Id: new(v.ID.String()), Slug: &v.Slug, Name: v.Name, Description: v.Description,
		CustomerId: v.CustomerID.String(), LicenseId: v.LicenseID.String(), DeploymentZoneId: zone,
		DeploymentZoneSlug: v.DeploymentZoneSlug, StartLicenseDate: v.StartLicenseDate,
		EndLicenseDate: v.EndLicenseDate, Metadata: &v.Metadata,
	}
}

func checkoutSession(v checkout.CheckoutSessionAdmin) onboarding.CheckoutSession {
	return onboarding.CheckoutSession{
		SessionID: v.SessionID.String(), Status: v.Status, Email: v.Email,
		CustomerSlug: v.CustomerSlug, InstanceSlug: v.InstanceSlug, CompletedAt: v.CompletedAt,
	}
}
