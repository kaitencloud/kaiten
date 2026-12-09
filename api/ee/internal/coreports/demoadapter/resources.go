package demoadapter

import (
	"context"

	sdk "github.com/kaitencloud/sdk-go"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/seed"
	"github.com/kaitencloud/kaiten/api/internal/kaiten"
	"github.com/kaitencloud/kaiten/api/internal/modules/components/createcomponent"
	"github.com/kaitencloud/kaiten/api/internal/modules/customers/createcustomer"
	"github.com/kaitencloud/kaiten/api/internal/modules/deploymentzones/createdeploymentzone"
	"github.com/kaitencloud/kaiten/api/internal/modules/deploymentzones/updatedeploymentzone"
	flagschema "github.com/kaitencloud/kaiten/api/internal/modules/featureflags/schema"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/createinstance"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/patchinstance"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/reportentitlementusagemetric"
	instanceschema "github.com/kaitencloud/kaiten/api/internal/modules/instances/schema"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/usage"
	"github.com/kaitencloud/kaiten/api/internal/modules/metadatafields/archivemetadatafield"
	"github.com/kaitencloud/kaiten/api/internal/modules/metadatafields/createmetadatafield"
	"github.com/kaitencloud/kaiten/api/internal/modules/metadatafields/getmetadatafields"
	metadatatype "github.com/kaitencloud/kaiten/api/internal/modules/metadatafields/infrastructure/db"
	metadataschema "github.com/kaitencloud/kaiten/api/internal/modules/metadatafields/schema"
	"github.com/kaitencloud/kaiten/api/internal/modules/metadatafields/updatemetadatafield"
	"github.com/kaitencloud/kaiten/api/internal/modules/releases/createrelease"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	"github.com/kaitencloud/kaiten/api/internal/shared/pagination"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

func (a adapter) createComponent(ctx context.Context, in sdk.ComponentInput) (sdk.Component, error) {
	return invoke(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) (sdk.Component, error) {
		previousID, err := parseOptionalID(in.PreviousComponentID)
		if err != nil {
			return sdk.Component{}, err
		}
		out, err := k.Components().Create(ctx, cl, &createcomponent.Command{
			Name: in.Name, Version: in.Version, Description: in.Description, PreviousComponentID: previousID, Slug: in.Slug,
		})
		if err != nil {
			return sdk.Component{}, err
		}
		return sdk.Component{Id: new(out.ID.String())}, nil
	})
}

func (a adapter) createRelease(ctx context.Context, in sdk.ReleaseInput) (sdk.Release, error) {
	return invoke(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) (sdk.Release, error) {
		components, err := parseIDs(in.ComponentIDs)
		if err != nil {
			return sdk.Release{}, err
		}
		out, err := k.Releases().Create(ctx, cl, &createrelease.Command{
			Version: in.Version, Description: in.Description, ComponentIDs: components, Slug: in.Slug,
		})
		if err != nil {
			return sdk.Release{}, err
		}
		return sdk.Release{Id: new(out.ID.String())}, nil
	})
}

func (a adapter) createDeploymentZone(ctx context.Context, in sdk.DeploymentZoneInput) (sdk.DeploymentZone, error) {
	return invoke(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) (sdk.DeploymentZone, error) {
		releaseID, err := parseOptionalID(in.ReleaseID)
		if err != nil {
			return sdk.DeploymentZone{}, err
		}
		out, err := k.DeploymentZones().Create(ctx, cl, &createdeploymentzone.Command{
			Name: in.Name, Type: in.Type, Description: in.Description, ReleaseID: releaseID, Metadata: in.Metadata, Slug: in.Slug,
		})
		if err != nil {
			return sdk.DeploymentZone{}, err
		}
		return sdk.DeploymentZone{Id: new(out.ID.String())}, nil
	})
}

func (a adapter) updateDeploymentZone(ctx context.Context, slug string, in sdk.DeploymentZoneInput) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		releaseID, err := parseOptionalID(in.ReleaseID)
		if err != nil {
			return err
		}
		return k.DeploymentZones().Update(ctx, cl, slug, &updatedeploymentzone.Command{
			Name: in.Name, Type: in.Type, Description: in.Description, ReleaseID: releaseID, Metadata: in.Metadata,
		})
	})
}

func (a adapter) createCustomer(ctx context.Context, in sdk.CustomerInput) (sdk.Customer, error) {
	return invoke(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) (sdk.Customer, error) {
		out, err := k.Customers().Create(ctx, cl, &createcustomer.Command{
			Name: in.Name, ExternalCustomerID: in.ExternalCustomerID, Slug: in.Slug,
		})
		if err != nil {
			return sdk.Customer{}, err
		}
		return sdk.Customer{Id: new(out.ID.String())}, nil
	})
}

func (a adapter) createInstance(ctx context.Context, in sdk.InstanceInput) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		customerID, err := parseID(in.CustomerID)
		if err != nil {
			return err
		}
		licenseID, err := parseID(in.LicenseID)
		if err != nil {
			return err
		}
		zoneID, err := parseOptionalID(in.DeploymentZoneID)
		if err != nil {
			return err
		}
		_, err = k.Instances().Create(ctx, cl, &createinstance.Command{
			Name: in.Name, Description: in.Description, CustomerID: customerID, LicenseID: licenseID, DeploymentZoneID: zoneID,
			StartLicenseDate: in.StartLicenseDate, EndLicenseDate: in.EndLicenseDate, Metadata: in.Metadata, Slug: in.Slug,
		})
		return err
	})
}

func (a adapter) updateInstanceStatus(ctx context.Context, slug string, status sdk.InstanceStatus) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		return k.Instances().Patch(ctx, cl, slug, &patchinstance.Command{Status: new(instanceschema.InstanceStatus(status))})
	})
}

func usageCommand(in sdk.UsageReportInput) *reportentitlementusagemetric.Command {
	cmd := &reportentitlementusagemetric.Command{
		Value: in.Value, Behavior: reportentitlementusagemetric.Behavior(in.Behavior), Metadata: in.Metadata,
	}
	if in.TransactionID != "" {
		cmd.TransactionID = &in.TransactionID
	}
	return cmd
}

func (a adapter) reportUsage(ctx context.Context, instance, entitlement string, in sdk.UsageReportInput) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		_, err := k.Instances().ReportEntitlementUsage(ctx, cl, instance, entitlement, usageCommand(in))
		return err
	})
}

func (a adapter) reportResourceUsage(ctx context.Context, instance, entitlement, resource string, in sdk.UsageReportInput) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		cmd, err := resourceUsageCommand(resource, in)
		if err != nil {
			return err
		}
		_, err = k.Instances().ReportEntitlementUsage(ctx, cl, instance, entitlement, cmd)
		return err
	})
}

// resourceUsageCommand is usageCommand for one resource, whose key the
// resource route checks before the use case sees it: so does this.
func resourceUsageCommand(resource string, in sdk.UsageReportInput) (*reportentitlementusagemetric.Command, error) {
	if !usage.ValidResourceKey(resource) {
		return nil, apierrors.UnprocessableEntity("ReportEntitlementUsageMetric.InvalidResourceKey",
			"resourceKey must be 1 to 128 characters of letters, digits, '.', '_', ':' and '-', and neither '.' nor '..'")
	}
	cmd := usageCommand(in)
	cmd.ResourceKey = &resource
	return cmd, nil
}

func metadataResult(f *metadataschema.MetadataField) sdk.MetadataField {
	return sdk.MetadataField{Id: new(f.ID.String()), Key: f.Key, ArchivedAt: f.ArchivedAt}
}

func (a adapter) createMetadataField(ctx context.Context, in sdk.MetadataFieldInput) (sdk.MetadataField, error) {
	return invoke(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) (sdk.MetadataField, error) {
		out, err := k.MetadataFields().Create(ctx, cl, &createmetadatafield.CreateMetadataFieldInput{
			ResourceType: metadatatype.MetadataFieldResourceType(in.ResourceType), Key: in.Key, Label: in.Label, JSONSchema: in.JSONSchema, DisplayOrder: in.DisplayOrder,
		})
		if err != nil {
			return sdk.MetadataField{}, err
		}
		return metadataResult(out), nil
	})
}

func (a adapter) updateMetadataField(ctx context.Context, field string, in sdk.MetadataFieldUpdateInput) (sdk.MetadataField, error) {
	return invoke(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) (sdk.MetadataField, error) {
		id, err := parseID(field)
		if err != nil {
			return sdk.MetadataField{}, err
		}
		out, err := k.MetadataFields().Update(ctx, cl, &updatemetadatafield.UpdateMetadataFieldInput{ID: id, Label: in.Label, JSONSchema: in.JSONSchema})
		if err != nil {
			return sdk.MetadataField{}, err
		}
		return metadataResult(out), nil
	})
}

func (a adapter) archiveMetadataField(ctx context.Context, field string) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		id, err := parseID(field)
		if err != nil {
			return err
		}
		_, err = k.MetadataFields().Archive(ctx, cl, &archivemetadatafield.Command{ID: id})
		return err
	})
}

func (a adapter) listMetadataFields(ctx context.Context, resourceType sdk.MetadataFieldResourceType) ([]sdk.MetadataField, error) {
	cmd := &getmetadatafields.Command{ResourceType: metadatatype.MetadataFieldResourceType(resourceType)}
	var fields []sdk.MetadataField
	var cursor *string
	for {
		page, err := invoke(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) (pagination.Page[*metadataschema.MetadataField], error) {
			return k.MetadataFields().List(ctx, cl, cmd, pagination.DefaultLimit, cursor)
		})
		if err != nil {
			return nil, err
		}
		for _, f := range page.Items {
			fields = append(fields, metadataResult(f))
		}
		cursor = page.NextCursor
		if cursor == nil {
			return fields, nil
		}
	}
}

func featureFlag(in seed.Flag) (*flagschema.FeatureFlag, error) {
	out := &flagschema.FeatureFlag{
		Name: in.Name, Slug: in.Slug, Type: string(in.Type), Description: in.Description, Enabled: in.Enabled,
		EventName: in.EventName, Metadata: in.Metadata,
		DefaultVariant: &flagschema.DefaultVariant{Type: flagschema.BasicType, Value: new(flagschema.BasicVariant(in.DefaultVariant))},
	}
	for _, v := range in.Variants {
		out.Variants = append(out.Variants, flagschema.Variant{Name: v.Name, Value: v.Value, Description: v.Description})
	}
	for _, t := range in.Targetings {
		rule, err := flagschema.NewRule(t.Rule)
		if err != nil {
			return nil, apierrors.Validation("Demo.InvalidTargetingRule", err.Error())
		}
		if t.Distribution == nil {
			out.Targetings = append(out.Targetings, &flagschema.BasicTargeting{
				Type: flagschema.BasicType, Name: t.Name, Rule: *rule, Variant: flagschema.BasicVariant(t.Variant),
			})
		} else {
			out.Targetings = append(out.Targetings, &flagschema.RolloutPercentageTargeting{
				Type: flagschema.RolloutPercentageType, Name: t.Name, Rule: *rule,
				RolloutPercentageVariant: flagschema.RolloutPercentageVariant{RolloutPercentage: flagschema.RolloutPercentage{Distribution: t.Distribution}},
			})
		}
	}
	return out, nil
}

func (a adapter) createFeatureFlag(ctx context.Context, in seed.Flag) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		flag, err := featureFlag(in)
		if err != nil {
			return err
		}
		_, err = k.FeatureFlags().Create(ctx, cl, flag)
		return err
	})
}

func (a adapter) updateFeatureFlag(ctx context.Context, slug string, in seed.Flag) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		flag, err := featureFlag(in)
		if err != nil {
			return err
		}
		return k.FeatureFlags().Update(ctx, cl, slug, flag)
	})
}

func (a adapter) deleteComponent(ctx context.Context, slug string) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		return k.Components().Delete(ctx, cl, slug)
	})
}

func (a adapter) deleteRelease(ctx context.Context, slug string) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		return k.Releases().Delete(ctx, cl, slug)
	})
}

func (a adapter) deleteDeploymentZone(ctx context.Context, slug string) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		return k.DeploymentZones().Delete(ctx, cl, slug)
	})
}

func (a adapter) deleteCustomer(ctx context.Context, slug string) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		return k.Customers().Delete(ctx, cl, slug)
	})
}

func (a adapter) deleteInstance(ctx context.Context, slug string) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		return k.Instances().Delete(ctx, cl, slug)
	})
}

func (a adapter) deleteFeatureFlag(ctx context.Context, slug string) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		return k.FeatureFlags().Delete(ctx, cl, slug)
	})
}
