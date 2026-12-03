package legacyadmin

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/clerk/clerk-sdk-go/v2"
	clerkorganizations "github.com/clerk/clerk-sdk-go/v2/organization"
	"github.com/google/uuid"
	sdk "github.com/kaitencloud/sdk-go"
	"k8s.io/client-go/kubernetes"

	"github.com/kaitencloud/kaiten/api/ee/internal/commands/legacyadmin/kbkprovisioning"
	"github.com/kaitencloud/kaiten/api/ee/internal/commands/legacyadmin/svixprovisioning"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/kbkbootstrap"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/onboarding"
	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/kaitencloud/kaiten/api/pkg/secretfile"
)

func verifyVendorClerk(ctx context.Context, cfg kbkEnsureConfig, externalID string) error {
	key, err := secretfile.Read(cfg.clerkKeyFile)
	if err != nil {
		return fmt.Errorf("read vendor Clerk key: %w", err)
	}
	org, err := clerkorganizations.NewClient(&clerk.ClientConfig{Key: clerk.String(key)}).Get(ctx, externalID)
	if err != nil {
		return fmt.Errorf("verify vendor Clerk organization: %w", err)
	}
	var metadata map[string]any
	if org == nil || org.ID != externalID || json.Unmarshal(org.PublicMetadata, &metadata) != nil || metadata[onboarding.PlatformOrganizationMarker] != true {
		return errors.New("saved vendor identity is not the marked organization in the configured Clerk application")
	}
	return nil
}

type organizationCredentialResolver interface {
	Resolve(context.Context, string) (context.Context, error)
}

type localTokenInventory interface {
	List(context.Context, string) ([]sdk.IssuedToken, error)
}

func preflightIssuedTokens(ctx context.Context, cfg kbkEnsureConfig, kube kubernetes.Interface, tokens localTokenInventory, orgID uuid.UUID, resolver organizationCredentialResolver) ([]kbkprovisioning.TokenSpec, error) {
	issued, err := tokens.List(ctx, orgID.String())
	if err != nil {
		return nil, fmt.Errorf("list vendor's issued credentials: %w", err)
	}
	var missing []kbkprovisioning.TokenSpec
	for _, spec := range issuedTokenSpecs(cfg.zones) {
		plaintext, err := svixprovisioning.ReadIssuedToken(ctx, kube, cfg.namespace, cfg.issuedTokenSecretName, spec.Key)
		if err != nil {
			return nil, err
		}
		var matching *sdk.IssuedToken
		for _, row := range issued {
			if row.Name != spec.Key {
				continue
			}
			if matching != nil {
				return nil, fmt.Errorf("ambiguous issued token %q; no rotation performed", spec.Key)
			}
			matching = &row
		}
		switch {
		case matching == nil && plaintext == "":
			missing = append(missing, spec)
		case matching == nil || plaintext == "":
			return nil, fmt.Errorf("issued token %q is missing its issuer row or durable output; no rotation performed", spec.Key)
		default:
			if err := verifyIssuedCredential(ctx, resolver, orgID, spec, plaintext, *matching); err != nil {
				return nil, err
			}
		}
	}
	return missing, nil
}

func verifyIssuedCredential(ctx context.Context, resolver organizationCredentialResolver, orgID uuid.UUID, spec kbkprovisioning.TokenSpec, plaintext string, row sdk.IssuedToken) error {
	invalid := fmt.Errorf("issued token %q has an invalid id, issuer binding, expiry or exact scope set; no rotation performed", spec.Key)
	id, err := uuid.Parse(dereference(row.Id))
	if err != nil || id == uuid.Nil || plaintext == "" || row.Name != spec.Key || dereference(row.Slug) == "" || row.ExpiresAt != nil || row.RevokedAt != nil || !exactScopes(dereference(row.Scopes), spec.Scopes) {
		return invalid
	}
	verified, err := resolver.Resolve(ctx, plaintext)
	if err != nil {
		return invalid
	}
	p, ok := principal.FromContext(verified)
	if !ok || p.IsPlatform() || p.OrganizationID != orgID || p.OrganizationTokenID != id || !exactScopes(p.Scopes, spec.Scopes) {
		return invalid
	}
	return nil
}

func verifyInitializedVendor(ctx context.Context, core *sdk.Client, id uuid.UUID, zones []kbkbootstrap.Zone) error {
	instance, err := core.Instances.Get(ctx, id.String())
	if err != nil {
		return fmt.Errorf("read initialized vendor grant: %w", err)
	}
	if dereference(instance.Slug) != id.String() || !validResourceID(dereference(instance.Id)) || !validResourceID(instance.CustomerId) || !validResourceID(instance.LicenseId) || !liveLicenseTerm(instance) {
		return errors.New("initialized vendor has an invalid instance or licence binding")
	}
	if err := verifyInstanceLicense(ctx, core, instance, kbkbootstrap.KaitenLicenseSlug); err != nil {
		return fmt.Errorf("verify initialized vendor licence: %w", err)
	}
	for _, wanted := range zones {
		zone, err := core.DeploymentZones.Get(ctx, wanted.Slug)
		if statusIs(err, http.StatusNotFound) {
			zone, err = core.DeploymentZones.Create(ctx, sdk.DeploymentZoneInput{Slug: &wanted.Slug, Name: wanted.Name, Description: wanted.Description, Type: wanted.Type})
		}
		if err != nil {
			return fmt.Errorf("ensure declared deployment zone %q: %w", wanted.Slug, err)
		}
		if dereference(zone.Slug) != wanted.Slug || !validResourceID(dereference(zone.Id)) || zone.Type != wanted.Type {
			return fmt.Errorf("deployment zone %q has a mismatched binding", wanted.Slug)
		}
	}
	return nil
}

func ensureFleetRegistrations(ctx context.Context, core *sdk.Client, cfg kbkEnsureConfig) error {
	for _, r := range cfg.registrations {
		id, _ := registrationID(r)
		instance, err := core.Instances.Get(ctx, id.String())
		if statusIs(err, http.StatusNotFound) {
			if _, err := kbkbootstrap.RegisterFleetInstance(ctx, core, r, cfg.zones); err != nil {
				return fmt.Errorf("register fleet %s: %w", id, err)
			}
			instance, err = core.Instances.Get(ctx, id.String())
		}
		if err != nil {
			return fmt.Errorf("read fleet grant %s: %w", id, err)
		}
		if err := verifyFleetGrant(ctx, core, r, id, instance); err != nil {
			return fmt.Errorf("verify fleet grant %s: %w", id, err)
		}
	}
	return nil
}

func verifyFleetGrant(ctx context.Context, core *sdk.Client, r kbkbootstrap.FleetRegistration, id uuid.UUID, instance sdk.Instance) error {
	customerSlug := strings.TrimSpace(r.CustomerSlug)
	if customerSlug == "" {
		customerSlug = "fleet-" + id.String()
	}
	customer, err := core.Customers.Get(ctx, customerSlug)
	if err != nil {
		return fmt.Errorf("read declared fleet customer %q: %w", customerSlug, err)
	}
	if dereference(instance.Slug) != id.String() || !validResourceID(dereference(instance.Id)) ||
		!validResourceID(instance.CustomerId) || dereference(customer.Id) != instance.CustomerId ||
		(r.ExternalCustomerID != "" && dereference(customer.ExternalCustomerId) != strings.TrimSpace(r.ExternalCustomerID)) {
		return errors.New("instance does not match the declared fleet customer binding")
	}
	zoneSlug := r.DeploymentZoneSlug
	if zoneSlug == "" {
		if dereference(instance.DeploymentZoneId) != "" {
			return errors.New("expected no zone in the fleet binding")
		}
	} else {
		zone, err := core.DeploymentZones.Get(ctx, zoneSlug)
		if err != nil {
			return fmt.Errorf("read declared fleet zone %q: %w", zoneSlug, err)
		}
		if !validResourceID(dereference(zone.Id)) || dereference(zone.Id) != dereference(instance.DeploymentZoneId) {
			return errors.New("instance does not match the declared fleet zone binding")
		}
	}
	if !liveLicenseTerm(instance) || (!r.StartLicenseDate.IsZero() && !r.StartLicenseDate.Equal(instance.StartLicenseDate)) ||
		(!r.EndLicenseDate.IsZero() && !r.EndLicenseDate.Equal(instance.EndLicenseDate)) {
		return errors.New("fleet does not have the declared active licence window")
	}
	wanted := strings.TrimSpace(r.LicenseSlug)
	if wanted == "" {
		for _, declared := range kbkbootstrap.Licenses() {
			if declared.IsDefault {
				wanted = declared.Slug
				break
			}
		}
	}
	return verifyInstanceLicense(ctx, core, instance, wanted)
}

func verifyInstanceLicense(ctx context.Context, core *sdk.Client, instance sdk.Instance, wanted string) error {
	if !validResourceID(instance.LicenseId) || dereference(instance.LicenseSlug) == "" || wanted == "" {
		return errors.New("instance has no verifiable licence")
	}
	license, err := core.Licenses.Get(ctx, dereference(instance.LicenseSlug))
	if err != nil {
		return fmt.Errorf("read assigned licence: %w", err)
	}
	if dereference(license.Id) != instance.LicenseId {
		return errors.New("assigned licence ID mismatch")
	}
	if wanted == kbkbootstrap.KaitenLicenseSlug || wanted == kbkbootstrap.BetaTesterLicenseSlug {
		family, err := core.LicenseFamilies.Get(ctx, wanted, nil)
		if err != nil {
			return fmt.Errorf("read declared licence family: %w", err)
		}
		if validResourceID(dereference(family.Id)) && dereference(license.FamilyId) == dereference(family.Id) {
			return nil
		}
	} else if dereference(license.Slug) == wanted {
		return nil
	}
	return fmt.Errorf("instance is not bound to declared licence %q", wanted)
}

func liveLicenseTerm(i sdk.Instance) bool {
	now := time.Now()
	return !i.StartLicenseDate.IsZero() && !i.StartLicenseDate.After(now) && i.EndLicenseDate.After(now)
}

func validResourceID(raw string) bool {
	id, err := uuid.Parse(raw)
	return err == nil && id != uuid.Nil
}

func statusIs(err error, status int) bool {
	var apiErr *sdk.Error
	return errors.As(err, &apiErr) && apiErr.StatusCode == status
}

func registrationID(r kbkbootstrap.FleetRegistration) (uuid.UUID, error) {
	if r.OrganizationID != "" {
		id, err := uuid.Parse(r.OrganizationID)
		if err != nil || id == uuid.Nil || id.String() != r.OrganizationID {
			return uuid.Nil, errors.New("invalid fleet organization UUID")
		}
		return id, nil
	}
	if r.ExternalOrganizationID == "" {
		return uuid.Nil, errors.New("no fleet organization identifier")
	}
	return externalid.DeriveOrganizationID(r.ExternalOrganizationID), nil
}
