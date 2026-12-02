package legacyadmin

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	sdk "github.com/kaitencloud/sdk-go"
	"github.com/spf13/cobra"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/kbkbootstrap"
)

// registerFleetTimeout covers a licence read, a zone read, two creates and a PATCH.
const registerFleetTimeout = 5 * time.Minute

type registerFleetOptions struct {
	externalOrganizationID string
	organizationID         string
	customerName           string
	customerSlug           string
	externalCustomerID     string
	instanceName           string
	description            string
	licenseSlug            string
	deploymentZone         string
	licenseYears           int
	demoSandbox            bool
	lifecycleStage         string

	kbkOrganizationID string
}

// buildRegisterFleetCmd registers an installation nobody onboarded.
//
// The one manual step in the bootstrap that has no automation anywhere: a customer
// who signs up through the storefront gets their instance row from saas-api's
// onboarding webhook, but an installation brought up by hand -- which the standalone
// production and demo installations both are -- has no webhook to create one. Its
// reporter then names an instance that does not exist, the entitlement check cannot
// be answered, and every gated create in that installation answers 503
// Entitlement.VerificationUnavailable. Which looks exactly like a credential problem
// and is not one.
//
// See kbkbootstrap.RegisterFleetInstance for why the slug has to be the derived
// organization id and cannot be anything else.
func buildRegisterFleetCmd() *cobra.Command {
	opts := registerFleetOptions{}

	cmd := &cobra.Command{
		Use:   "register-fleet",
		Short: "Create the KbK customer and instance rows an installation needs in order to report usage",
		Long: strings.TrimSpace(`
Creates the customer and instance rows a self-managed Kaiten installation reports
against, under the slug its reporter actually names.

The slug is not a choice. An installation's reporter attributes usage to the
reporting organization's internal id, and both sides derive that id from the
organization's external (Clerk) id rather than exchanging it -- so the instance's
slug must equal that derived value. Register it under anything else and the rows
exist, the credential works, and every gated create still answers 503
Entitlement.VerificationUnavailable, because the instance the reports name is
missing.

Safe to re-run: both creates converge on a conflict. A slug already held by a
DIFFERENT customer is refused rather than adopted.

Example -- registering the standalone production installation:

  kaiten-admin-tools register-fleet \
    --external-organization-id org_2abcXYZ \
    --customer-name "Northwind Traders" \
    --deployment-zone kaiten

Print what the fleet is actually sending, to compare against --external-organization-id:
that installation's own logs name the instance slug on every report.`),
		Args: cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			return runRegisterFleet(cmd.Context(), opts)
		},
	}

	flags := cmd.Flags()
	flags.StringVar(&opts.externalOrganizationID, "external-organization-id", "",
		"The installation's organization id in its own identity provider; the instance slug is derived from it")
	flags.StringVar(&opts.organizationID, "organization-id", "",
		"Literal internal organization id, for an installation whose row predates derivation and carries a hand-written uuid")
	flags.StringVar(&opts.customerName, "customer-name", "", "The commercial customer the instance hangs off (required)")
	flags.StringVar(&opts.customerSlug, "customer-slug", "", "Slug addressing that customer; derived from the instance slug when omitted")
	flags.StringVar(&opts.externalCustomerID, "external-customer-id", "", "The customer's id in your own system of record")
	flags.StringVar(&opts.instanceName, "instance-name", "", "Display name for the instance")
	flags.StringVar(&opts.description, "description", "", "Description for the instance")
	flags.StringVar(&opts.licenseSlug, "license", "", "Licence slug to issue; the default licence when omitted")
	flags.StringVar(&opts.deploymentZone, "deployment-zone", "",
		"Declared deployment zone slug to place the instance in; must be one this deployment declares")
	flags.IntVar(&opts.licenseYears, "license-years", 0, "Length of the licence window in years (0 uses the built-in default)")
	flags.BoolVar(&opts.demoSandbox, "demo", false, "Mark the instance as a demo sandbox, which the demo-sandbox flag targets")
	flags.StringVar(&opts.lifecycleStage, "lifecycle-stage", "", "Commercial lifecycle stage to stamp (ACTIVE when omitted)")
	flags.StringVar(&opts.kbkOrganizationID, "kbk-organization-id", "",
		"KbK's own platform organization id, whose Core holds these rows; read from the platform identity ConfigMap when omitted")

	return cmd
}

func runRegisterFleet(ctx context.Context, opts registerFleetOptions) error {
	cfg, err := loadCoreAdminConfig()
	if err != nil {
		return err
	}

	ctx, cancel := context.WithTimeout(ctx, registerFleetTimeout)
	defer cancel()

	platformClient, err := newPlatformClient(cfg.platformAPIURL, cfg.platformTokenFile)
	if err != nil {
		return err
	}

	kbkOrganizationID, err := resolveOrganizationID(ctx, cfg, opts.kbkOrganizationID)
	if err != nil {
		return err
	}

	organizationID, err := uuid.Parse(kbkOrganizationID)
	if err != nil {
		return fmt.Errorf("parse platform organization id %q: %w", kbkOrganizationID, err)
	}

	registration := opts.registration()

	zones, err := loadFleetInventory()
	if err != nil {
		return err
	}

	// The same short-lived working token the bootstrap uses, for the same reason:
	// the Core API refuses a platform credential outright, and a token minted for
	// one run and revoked at the end of it leaves nothing behind when the run fails.
	return withWorkingToken(ctx, cfg.coreAPIURL, platformClient, organizationID,
		func(ctx context.Context, coreClient *sdk.Client) error {
			result, err := kbkbootstrap.RegisterFleetInstance(ctx, coreClient, registration, zones)
			if err != nil {
				return err
			}

			printRegistration(result)

			return nil
		})
}

func (o registerFleetOptions) registration() kbkbootstrap.FleetRegistration {
	registration := kbkbootstrap.FleetRegistration{
		ExternalOrganizationID: o.externalOrganizationID,
		OrganizationID:         o.organizationID,
		CustomerName:           o.customerName,
		CustomerSlug:           o.customerSlug,
		ExternalCustomerID:     o.externalCustomerID,
		InstanceName:           o.instanceName,
		Description:            o.description,
		LicenseSlug:            o.licenseSlug,
		DeploymentZoneSlug:     o.deploymentZone,
		DemoSandbox:            o.demoSandbox,
		LifecycleStage:         o.lifecycleStage,
	}

	if o.licenseYears > 0 {
		start := time.Now().UTC()
		registration.StartLicenseDate = start
		registration.EndLicenseDate = start.AddDate(o.licenseYears, 0, 0)
	}

	return registration
}

// printRegistration puts the slug on stdout rather than only in the log, because it
// is the value an operator has to compare against what the installation's reporter is
// sending -- and a mismatch there is the whole failure mode this command prevents.
func printRegistration(result kbkbootstrap.FleetRegistrationResult) {
	fmt.Printf("\ninstance slug : %s\n", result.InstanceSlug)
	fmt.Printf("customer slug : %s (id %s)\n", result.CustomerSlug, result.CustomerID)
	fmt.Printf("licence       : %s\n", result.LicenseSlug)
	fmt.Printf("created       : instance=%t customer=%t\n\n", result.InstanceCreated, result.CustomerCreated)
	fmt.Printf("The installation must report against %q. If its logs name a different slug,\n", result.InstanceSlug)
	fmt.Print("the organization id you registered is not the one it derives.\n\n")
}
