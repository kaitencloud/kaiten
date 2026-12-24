// Package demoadapter connects the same-process EE demo to Core's
// credentialed facades, without a transport or service credential.
package demoadapter

import (
	"context"
	"time"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/seed"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/platform/principal"
	"github.com/kaitencloud/kaiten/api/internal/kaiten"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
)

// New builds the local demo port. resolve must verify the raw organization
// credential in Core, including service-account tokens. facade is lazy so
// the port can be wired before Core starts.
func New(facade func() *kaiten.Kaiten, resolve func(context.Context, string) (caller.OrganizationCaller, error)) seed.Core {
	a := adapter{facade: facade, resolve: resolve}
	return seed.Core{
		BillingCapabilities:         a.billingCapabilities,
		CreateServiceAccount:        a.createServiceAccount,
		GetServiceAccount:           a.getServiceAccount,
		ListServiceAccountTokens:    a.listServiceAccountTokens,
		CreateServiceAccountToken:   a.createServiceAccountToken,
		RevokeServiceAccountToken:   a.revokeServiceAccountToken,
		CreateEntitlementGroup:      a.createEntitlementGroup,
		DeleteEntitlementGroup:      a.deleteEntitlementGroup,
		CreateEntitlement:           a.createEntitlement,
		UpdateEntitlement:           a.updateEntitlement,
		DeleteEntitlement:           a.deleteEntitlement,
		CreateLicense:               a.createLicense,
		ArchiveLicense:              a.archiveLicense,
		DeleteLicense:               a.deleteLicense,
		AssociateLicenseEntitlement: a.associateLicenseEntitlement,
		UnassignLicenseEntitlement:  a.unassignLicenseEntitlement,
		GetLicenseFamily:            a.getLicenseFamily,
		UpdateLicenseFamily:         a.updateLicenseFamily,
		CreateLicensePrice:          a.createLicensePrice,
		ListLicensePrices:           a.listLicensePrices,
		DeprecateLicensePrice:       a.deprecateLicensePrice,
		CreateAddon:                 a.createAddon,
		DeleteAddon:                 a.deleteAddon,
		CreateAddonPrice:            a.createAddonPrice,
		AssignAddonEntitlement:      a.assignAddonEntitlement,
		ListAddonEntitlements:       a.listAddonEntitlements,
		UnassignAddonEntitlement:    a.unassignAddonEntitlement,
		SetAddonCompatibility:       a.setAddonCompatibility,
		UpdateAddonFamily:           a.updateAddonFamily,
		CreateVoucher:               a.createVoucher,
		LookupVoucher:               a.lookupVoucher,
		PublishVoucher:              a.publishVoucher,
		ArchiveVoucher:              a.archiveVoucher,
		DeleteVoucher:               a.deleteVoucher,
		CreateComponent:             a.createComponent,
		DeleteComponent:             a.deleteComponent,
		CreateRelease:               a.createRelease,
		DeleteRelease:               a.deleteRelease,
		CreateMetadataField:         a.createMetadataField,
		UpdateMetadataField:         a.updateMetadataField,
		ListMetadataFields:          a.listMetadataFields,
		ArchiveMetadataField:        a.archiveMetadataField,
		CreateDeploymentZone:        a.createDeploymentZone,
		UpdateDeploymentZone:        a.updateDeploymentZone,
		DeleteDeploymentZone:        a.deleteDeploymentZone,
		CreateCustomer:              a.createCustomer,
		DeleteCustomer:              a.deleteCustomer,
		CreateInstance:              a.createInstance,
		UpdateInstanceStatus:        a.updateInstanceStatus,
		DeleteInstance:              a.deleteInstance,
		ReportUsage:                 a.reportUsage,
		CreateFeatureFlag:           a.createFeatureFlag,
		UpdateFeatureFlag:           a.updateFeatureFlag,
		DeleteFeatureFlag:           a.deleteFeatureFlag,
		ListExisting:                a.listExisting,

		UpdateLicenseEntitlementNotes: a.updateLicenseEntitlementNotes,
		CreateShapedEntitlement:       a.createShapedEntitlement,
		UpdateShapedEntitlement:       a.updateShapedEntitlement,
		ReportResourceUsage:           a.reportResourceUsage,
	}
}

type adapter struct {
	facade  func() *kaiten.Kaiten
	resolve func(context.Context, string) (caller.OrganizationCaller, error)
}

// Resolve anew for every operation, as the SDK-backed flow does. A detached
// background run (and the Ops Team switch in Seed) must never trust the EE
// principal's cached scopes or infer a Core actor from a provider subject.
func (a adapter) organization(ctx context.Context) (caller.OrganizationCaller, error) {
	p, ok := principal.FromContext(ctx)
	if !ok || p == nil || p.Token == "" || p.ExternalOrganizationID == "" {
		return caller.OrganizationCaller{}, apierrors.Unauthorized("Demo.MissingCredential", "no organization credential in demo context")
	}
	cl, err := a.resolve(ctx, p.Token)
	if err != nil {
		return caller.OrganizationCaller{}, err
	}
	if cl.OrganizationID() != externalid.DeriveOrganizationID(p.ExternalOrganizationID) {
		return caller.OrganizationCaller{}, apierrors.Forbidden("Demo.OrganizationMismatch", "credential does not belong to the demo organization")
	}
	return cl, nil
}

// Match the split SDK's per-operation time bound even when the parent
// request has detached the run from its own deadline.
const operationTimeout = 30 * time.Second

func invoke[T any](a adapter, ctx context.Context, fn func(context.Context, *kaiten.Kaiten, caller.OrganizationCaller) (T, error)) (T, error) {
	var zero T
	ctx, cancel := context.WithTimeout(ctx, operationTimeout)
	defer cancel()
	cl, err := a.organization(ctx)
	if err != nil {
		return zero, err
	}
	k := a.facade()
	if k == nil {
		return zero, apierrors.Unavailable("Demo.CoreUnavailable", "Core is not ready")
	}
	return fn(ctx, k, cl)
}

func execute(a adapter, ctx context.Context, fn func(context.Context, *kaiten.Kaiten, caller.OrganizationCaller) error) error {
	_, err := invoke(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) (struct{}, error) {
		return struct{}{}, fn(ctx, k, cl)
	})
	return err
}

func deref[T any](p *T) T {
	if p == nil {
		var zero T
		return zero
	}
	return *p
}

func stringPtr[T ~string](p *T) *string {
	if p == nil {
		return nil
	}
	return new(string(*p))
}

func parseID(value string) (uuid.UUID, error) {
	id, err := uuid.Parse(value)
	if err != nil {
		return uuid.Nil, apierrors.Validation("Demo.InvalidID", "expected a Core resource UUID")
	}
	return id, nil
}

func parseOptionalID(value *string) (*uuid.UUID, error) {
	if value == nil {
		return nil, nil
	}
	id, err := parseID(*value)
	if err != nil {
		return nil, err
	}
	return &id, nil
}

func parseIDs(values []string) ([]uuid.UUID, error) {
	if values == nil {
		return nil, nil
	}
	ids := make([]uuid.UUID, len(values))
	for i, value := range values {
		id, err := parseID(value)
		if err != nil {
			return nil, err
		}
		ids[i] = id
	}
	return ids, nil
}
