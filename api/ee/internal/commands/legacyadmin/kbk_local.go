package legacyadmin

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"slices"
	"time"

	"github.com/google/uuid"
	sdk "github.com/kaitencloud/sdk-go"
	"github.com/spf13/cobra"

	"github.com/kaitencloud/kaiten/api/ee/internal/commands/legacyadmin/kbkprovisioning"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/kbkbootstrap"
)

const (
	// kbkBootstrapLocalTimeout covers the whole local sequence. Shorter than
	// the production one, which also waits on Clerk and Svix.
	kbkBootstrapLocalTimeout = 5 * time.Minute

	// defaultLocalOrganizationExternalID is the external id Core's dev seeder
	// gives the metering organization. A literal is right here and wrong in
	// production: production's comes from Clerk and is not predictable, while
	// a local stack's is a fixture with a fixed name.
	defaultLocalOrganizationExternalID = "org_dogfooding"

	// defaultLocalOrganizationName is what the organization is called if this
	// command is the one that creates it. It matches the name Core's `saas`
	// seed profile uses for the same org, so whichever of the two runs
	// first (there is no ordering between them -- see kbk-setup's own
	// depends_on in compose.yml), the name is the same either way.
	defaultLocalOrganizationName = "Kaiten (Dogfooding)"

	// tokenRefreshGrace is how long this command waits, after replacing the
	// reporting credential, for the processes reading that file to pick the
	// replacement up.
	//
	// Two poll intervals, not one: a reader that read the file microseconds
	// before the rename sees the old contents and does not look again until
	// its next tick, so one interval is the best case rather than the bound.
	//
	// The interval it is two of is one second, in both readers --
	// flagcheck.Checker here and dogfooding.Reporter in Core -- and both keep
	// it private, so this is a stated value and not a derived one. It is not
	// imported on purpose: reaching flagcheck's constant would link the
	// OpenFeature SDK into a binary whose whole job is minting platform
	// credentials, and a smaller dependency graph is worth more there than a
	// compile-time link to a development-only grace period. Raising either
	// reader's interval above 500ms without raising this makes the wait too
	// short again; the cost of that is one poll interval of local staleness.
	tokenRefreshGrace = 2 * time.Second
)

// kbkBootstrapLocalOptions splits this command's work into the two halves the
// compose stack has to run at different moments.
//
// The split exists because of a compose constraint rather than a logical one.
// The tracked-instance fixture asks Core for the local organizations' ids, so it
// can only run after the service that creates them -- and that service now sits
// behind a compose profile (kaiten's `accounts`). Compose rejects a project in
// which an enabled service depends on a service whose profile is not active, so
// one service needing both the unprofiled platform credential and the profiled
// organizations made the merged project invalid with no profile on. Two
// services, one per half, is a valid project under every profile combination.
//
// Neither flag is the default: with no flags this command does what it always
// did, which is what a developer driving it by hand wants.
type kbkBootstrapLocalOptions struct {
	// skipTrackedInstances configures the deployment and issues the reporting
	// credential, and leaves the fixture alone. Both of those concern the
	// metering organization only, so this half needs no other organization to
	// exist yet.
	skipTrackedInstances bool

	// onlyTrackedInstances creates the fixture and nothing else. It still
	// ensures the metering organization and mints itself a working Core token,
	// because the fixture talks to Core; what it does not touch is the
	// configuration or the reporting credential the running stack is holding.
	onlyTrackedInstances bool
}

// buildKbkBootstrapLocalCmd is kbk-bootstrap for a developer's machine: the
// metering organization, the dogfooding configuration, the tracked instances
// the local organizations report against, and the reporting credential Core
// reads from a file.
//
// A sibling command rather than flags on kbk-bootstrap, because that one is
// unconditionally a cluster workload -- it builds an in-cluster Kubernetes
// client, reads the vendor's Clerk key and the Svix root token from mounted
// Secrets, and writes Secrets and a ConfigMap back. None of that exists in
// compose, and the half that does is exactly the half that is shared: both
// commands ensure an organization, configure it through withWorkingToken, and
// issue credentials with kbkprovisioning.
//
// What this command adds, and production must never have, is the tracked
// instances: production KbK gets those from onboarding.
func buildKbkBootstrapLocalCmd() *cobra.Command {
	var opts kbkBootstrapLocalOptions

	cmd := &cobra.Command{
		Use:   "kbk-bootstrap-local",
		Short: "Bootstrap a local Kaiten-by-Kaiten: configuration, development fixture and reporting credential",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			return runKbkBootstrapLocal(cmd.Context(), opts)
		},
	}

	cmd.Flags().BoolVar(&opts.skipTrackedInstances, "skip-tracked-instances", false,
		"configure the deployment and issue the reporting credential, but create no tracked customers or instances")
	cmd.Flags().BoolVar(&opts.onlyTrackedInstances, "only-tracked-instances", false,
		"create only the tracked customers and instances, assuming the configuration and the reporting credential exist")
	cmd.MarkFlagsMutuallyExclusive("skip-tracked-instances", "only-tracked-instances")

	return cmd
}

func runKbkBootstrapLocal(ctx context.Context, opts kbkBootstrapLocalOptions) error {
	cfg, err := loadKbkBootstrapLocalConfig(opts)
	if err != nil {
		return err
	}

	ctx, cancel := context.WithTimeout(ctx, kbkBootstrapLocalTimeout)
	defer cancel()

	platformClient, err := newPlatformClient(cfg.platformAPIURL, cfg.platformTokenFile)
	if err != nil {
		return err
	}

	name := defaultLocalOrganizationName
	organization, err := platformClient.Organizations.Ensure(ctx, sdk.EnsureOrganizationInput{
		ExternalID: cfg.organizationExternalID,
		Name:       &name,
	})
	if err != nil {
		return fmt.Errorf("ensure the metering organization %q: %w", cfg.organizationExternalID, err)
	}

	organizationID, err := uuid.Parse(organization.Id)
	if err != nil {
		return fmt.Errorf("parse platform organization id %q: %w", organization.Id, err)
	}
	slog.InfoContext(ctx, "platform organization ready",
		"organizationId", organization.Id, "externalId", organization.ExternalId, "name", organization.Name)

	// One working token for both steps: the fixture licenses its instances
	// with the licence the configuration creates, so it has to run second and
	// there is nothing to gain from minting twice.
	zones, err := loadFleetInventory()
	if err != nil {
		return err
	}

	if err := withWorkingToken(ctx, cfg.coreAPIURL, platformClient, organizationID,
		func(ctx context.Context, coreClient *sdk.Client) error {
			if !opts.onlyTrackedInstances {
				if err := configureDeployment(ctx, coreClient, cfg.coreAPIURL, organizationID, zones); err != nil {
					return err
				}
			}

			if opts.skipTrackedInstances {
				// Said out loud, because the fixture's absence is what a 503 on
				// every metered create looks like, and the service that creates
				// it is behind a profile this run did not ask for.
				slog.InfoContext(ctx, "skipping the tracked-instance fixture",
					"reason", "--skip-tracked-instances", "createdBy", "kbk-instances")

				return nil
			}

			return kbkbootstrap.SeedLocalFixture(ctx, coreClient, platformClient.Organizations)
		}); err != nil {
		return err
	}

	// Last, because it is what unblocks everything else: Core's reporter waits
	// on this file, and saas-api's own client reads the same one. Writing it
	// before the configuration existed would mean reporting against
	// entitlements that were not there yet.
	//
	// Not in the fixture-only run: that one is a second pass over a stack whose
	// credential is already on disk and already loaded, and re-minting it there
	// would rotate a token out from under a running API for no reason.
	if opts.onlyTrackedInstances {
		return nil
	}

	return ensureLocalReportingToken(ctx, cfg, platformClient, organization.Id)
}

// ensureLocalReportingToken gives the local stack the one credential it
// reports with.
//
// One credential rather than production's several, because locally there is
// one consumer of each kind and they read the same file: Core's reporter needs
// to write instances, saas-api's demo-sandbox check needs to read flags, and a
// fleet's reporting scopes are already the union of the two.
//
// Skips the mint when the stored credential still authenticates, which is what
// EnsureToken does for every credential -- so a repeated start does not rotate
// a token out from under a running API.
func ensureLocalReportingToken(
	ctx context.Context,
	cfg kbkBootstrapLocalConfig,
	platformClient *sdk.PlatformClient,
	organizationID string,
) error {
	params := kbkprovisioning.TokenParams{
		OrganizationID: organizationID,
		Store:          kbkprovisioning.NewFileStore(filepath.Dir(cfg.dogfoodingTokenFile)),
		Minter:         platformClient.Tokens,
		Lister:         platformTokenLister{tokens: platformClient.Tokens},
		Revoker:        platformClient.Tokens,
		// nil is the decision, not an omission -- see ensureIssuedTokens.
		Probe: nil,
	}

	// The store key is the file's own name, because the consumers are
	// configured with a path rather than with a key: this is the one place
	// where what the credential is called and where it lands have to agree.
	spec := kbkprovisioning.TokenSpec{
		Key:    filepath.Base(cfg.dogfoodingTokenFile),
		Scopes: kbkprovisioning.ZoneTokenScopes,
		// A fleet's scopes include read:feature_flags, so the flag list is
		// the probe -- same as ZoneToken's, which this spec is otherwise a
		// hand-built copy of.
		Probe: kbkprovisioning.ProbeFeatureFlags,
	}

	minted, err := kbkprovisioning.EnsureToken(ctx, params, spec)
	if err != nil {
		return err
	}

	// Nothing rotated: whatever is already running is already holding this
	// exact credential, so there is nothing to wait for.
	if !minted {
		return nil
	}

	// A replacement was minted, so somebody may be holding the one it
	// replaced. Both readers of this file re-read it on a ticker rather than
	// capturing it -- saas-api's flagcheck.Checker and Core's dogfooding
	// reporter -- so the old credential stops being presented within one poll
	// interval. Sitting out that interval here is what makes this command's
	// exit mean "the stack is reporting with the new credential" instead of
	// "the new credential is on disk".
	//
	// It matters most on a re-run against a stack that is already up: minting
	// happens because the parent platform token was replaced, which
	// cascade-revokes the child, and until the readers reload, every metered
	// create 503s and every demo-sandbox check answers false. Without this
	// wait the command exits into that window and whatever runs next -- a
	// task step, a test, a developer's curl -- sees the failure and has no way
	// to tell it from the real answer.
	slog.Info("waiting for readers to reload the replacement credential", "wait", tokenRefreshGrace)

	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(tokenRefreshGrace):
	}

	return nil
}

type kbkBootstrapLocalConfig struct {
	coreAPIURL             string
	platformAPIURL         string
	platformTokenFile      string
	dogfoodingTokenFile    string
	organizationExternalID string
}

func loadKbkBootstrapLocalConfig(opts kbkBootstrapLocalOptions) (kbkBootstrapLocalConfig, error) {
	cfg := kbkBootstrapLocalConfig{
		coreAPIURL:        os.Getenv("KAITEN_CORE_API_URL"),
		platformAPIURL:    os.Getenv("KAITEN_PLATFORM_API_URL"),
		platformTokenFile: os.Getenv("KAITEN_PLATFORM_TOKEN_FILE"),
		// The same variable Core's own reporter reads, pointed at the same
		// file: this command is the writer, and the API and saas-api are the
		// readers.
		dogfoodingTokenFile:    os.Getenv("KAITEN_METERED_TOKEN_FILE"),
		organizationExternalID: envOrDefault("KAITEN_METERED_ORGANIZATION_EXTERNAL_ID", defaultLocalOrganizationExternalID),
	}

	required := map[string]string{
		"KAITEN_CORE_API_URL":        cfg.coreAPIURL,
		"KAITEN_PLATFORM_API_URL":    cfg.platformAPIURL,
		"KAITEN_PLATFORM_TOKEN_FILE": cfg.platformTokenFile,
	}
	// Only the run that writes the credential needs to be told where it goes. A
	// fixture-only run does not touch that file, and demanding the path anyway
	// would put a variable in the fixture service's environment whose only
	// purpose was to satisfy this check.
	if !opts.onlyTrackedInstances {
		required["KAITEN_METERED_TOKEN_FILE"] = cfg.dogfoodingTokenFile
	}

	var missing []string
	for name, value := range required {
		if value == "" {
			missing = append(missing, name)
		}
	}
	if len(missing) > 0 {
		slices.Sort(missing)

		return kbkBootstrapLocalConfig{}, fmt.Errorf("missing required env vars: %v", missing)
	}

	return cfg, nil
}
