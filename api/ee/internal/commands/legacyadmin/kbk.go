package legacyadmin

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/clerk/clerk-sdk-go/v2"
	"github.com/google/uuid"
	"github.com/kaitencloud/kaiten/api/pkg/secretfile"
	sdk "github.com/kaitencloud/sdk-go"
	"github.com/spf13/cobra"
	"k8s.io/client-go/kubernetes"

	"github.com/kaitencloud/kaiten/api/ee/internal/commands/legacyadmin/kbkprovisioning"
	"github.com/kaitencloud/kaiten/api/ee/internal/commands/legacyadmin/svixprovisioning"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/kbkbootstrap"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/onboarding"
)

const (
	// workingTokenTTL bounds the organization-scoped token this command
	// uses for the configuration steps. It only has to outlive one run, and
	// expiring on its own is what keeps a failed run from leaving a usable
	// credential behind.
	workingTokenTTL = time.Hour

	// kbkBootstrapTimeout covers the whole sequence: Clerk, the Platform
	// API, the configuration, one mint per consumer, and Svix.
	kbkBootstrapTimeout = 10 * time.Minute

	// saasAPITokenKey is the store key holding saas-api's own credential.
	// It reads flags to answer "is this instance a demo sandbox" and counts the
	// webhook events each organization publishes against its licence -- see
	// kbkprovisioning.SaaSAPITokenScopes.
	saasAPITokenKey = "saas-api"

	// kbkSelfTokenZone names KbK's own reporting credential the way a fleet's is
	// named, zone-<slug>, though KbK has no deployment zone: its reporter reports to
	// the deployment it runs in. The store key it gives is what the KbK release
	// mounts (flux/kaiten-kbk.yaml).
	kbkSelfTokenZone = "kbk-self"

	// saasAPIOnboardingTokenKey is the store key holding the credential
	// saas-api's onboarding endpoint writes with. Separate from
	// saasAPITokenKey because it is a different capability in the opposite
	// direction -- it renames a newly onboarded instance to the slug its
	// Clerk organization derives to, and reads nothing at all -- so a leak of
	// either one is a leak of one capability rather than both.
	//nolint:gosec // G101 false positive: a store key naming a credential,
	// not the credential itself -- the value it addresses is minted at run
	// time and never appears in this tree.
	saasAPIOnboardingTokenKey = "saas-api-onboarding"
)

// buildKbkBootstrapCmd bootstraps the Kaiten-by-Kaiten deployment: the
// vendor's own Clerk organization, the matching Kaiten organization, the
// dogfooding configuration, one credential per consumer -- a reporting one
// per deployment zone plus saas-api's own reader -- and the Svix
// environment that carries INSTANCE_CREATED back to saas-api's onboarding
// endpoint.
//
// Everything it does to Kaiten goes over HTTP with a platform credential
// mounted from a Secret. It never touches Kaiten's database: credentials
// are minted database-side by kaiten's own admin-tools, because a token
// minted over the Platform API is inside its parent's revocation cascade
// and a bootstrap credential must not be.
//
// Safe to re-run. The Clerk organization is adopted by marker, the Kaiten
// organization is an upsert on its external id, every configuration create
// tolerates a conflict, and a consumer whose stored credential still
// authenticates is skipped rather than re-minted.
func buildKbkBootstrapCmd() *cobra.Command {
	var ensureLocal bool
	cmd := &cobra.Command{
		Use:   "kbk-bootstrap",
		Short: "Bootstrap the Kaiten-by-Kaiten organization, configuration, credentials and Svix environment",
		// The former name, from when this command only did the Svix half.
		// Deprecated, kept for one release so a chart that has not been
		// re-rendered yet still resolves; it runs the full sequence.
		Aliases: []string{"svix-bootstrap"},
		Args:    cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			if ensureLocal {
				return runKbkEnsureLocal(cmd.Context())
			}
			return runKbkBootstrap(cmd.Context())
		},
	}
	cmd.Flags().BoolVar(&ensureLocal, "ensure-local", false, "Provision from the local issuer database without a serving API; preserve initialized credentials")
	return cmd
}

func runKbkBootstrap(ctx context.Context) error {
	cfg, err := loadKbkBootstrapConfig()
	if err != nil {
		return err
	}

	svixCfg, err := loadSvixBootstrapConfig()
	if err != nil {
		return err
	}

	zones, err := loadFleetInventory()
	if err != nil {
		return err
	}

	ctx, cancel := context.WithTimeout(ctx, kbkBootstrapTimeout)
	defer cancel()

	k8sClient, err := svixprovisioning.NewInClusterClient()
	if err != nil {
		return fmt.Errorf("build kubernetes client: %w", err)
	}

	clerkOrg, err := ensurePlatformClerkOrganization(ctx, cfg)
	if err != nil {
		return err
	}

	platformClient, err := newPlatformClient(cfg.platformAPIURL, cfg.platformTokenFile)
	if err != nil {
		return err
	}

	organization, err := platformClient.Organizations.Ensure(ctx, sdk.EnsureOrganizationInput{
		ExternalID: clerkOrg.ID,
		Name:       &clerkOrg.Name,
	})
	if err != nil {
		return fmt.Errorf("ensure kaiten platform organization for clerk org %q: %w", clerkOrg.ID, err)
	}

	organizationID, err := uuid.Parse(organization.Id)
	if err != nil {
		return fmt.Errorf("parse platform organization id %q: %w", organization.Id, err)
	}
	slog.InfoContext(ctx, "platform organization ready",
		"organizationId", organization.Id, "externalId", organization.ExternalId, "name", organization.Name)

	if err := withWorkingToken(ctx, cfg.coreAPIURL, platformClient, organizationID,
		func(ctx context.Context, coreClient *sdk.Client) error {
			return configureDeployment(ctx, coreClient, cfg.coreAPIURL, organizationID, zones)
		}); err != nil {
		return err
	}

	if err := ensureIssuedTokens(ctx, cfg, platformClient, k8sClient, organization.Id, zones); err != nil {
		return err
	}

	// Svix last of the remote work: it is the only step whose failure
	// leaves nothing half-created, so a Svix outage costs a re-run of the
	// steps above rather than a partially configured deployment. The
	// application's Uid is the platform organization's id -- one
	// application per organization, which is what makes GetOrCreate a
	// lookup rather than a guess.
	if err := provisionSvix(ctx, svixCfg, k8sClient, organization.Id); err != nil {
		return err
	}

	if err := kbkprovisioning.UpsertPlatformIdentity(ctx, k8sClient, cfg.namespace, cfg.identityConfigMapName,
		clerkOrg.ID, organization.Id); err != nil {
		return fmt.Errorf("publish platform identity: %w", err)
	}
	slog.InfoContext(ctx, "platform identity published", "configMap", cfg.identityConfigMapName)

	return nil
}

// ensurePlatformClerkOrganization resolves the vendor's own organization in
// the KbK Clerk application. The key is read here and passed down rather
// than mounted anywhere else: this pod is the only place in the deployment
// that holds it.
func ensurePlatformClerkOrganization(ctx context.Context, cfg kbkBootstrapConfig) (*clerk.Organization, error) {
	clerkKey, err := secretfile.Read(cfg.clerkKeyFile)
	if err != nil {
		return nil, fmt.Errorf("read kbk clerk key from %s: %w", cfg.clerkKeyFile, err)
	}

	org, err := onboarding.EnsurePlatformOrganization(ctx, clerkKey, cfg.platformOrgHint)
	if err != nil {
		return nil, fmt.Errorf("ensure platform clerk organization: %w", err)
	}
	slog.InfoContext(ctx, "platform clerk organization ready", "clerkOrganizationId", org.ID, "name", org.Name)

	return org, nil
}

// withWorkingToken runs do against the Core API with a short-lived
// organization-scoped token, minted for this run and revoked at the end of
// it. The platform credential cannot make these calls itself: the Core API
// refuses a platform credential outright, which is the boundary that keeps a
// bootstrap credential from being a general-purpose one.
//
// One token for everything a run does over the Core API, rather than one per
// step: the mint is the privileged operation here, and doing it twice would
// leave two credentials to revoke for no gain.
func withWorkingToken(
	ctx context.Context,
	coreAPIURL string,
	platformClient *sdk.PlatformClient,
	organizationID uuid.UUID,
	do func(ctx context.Context, coreClient *sdk.Client) error,
) error {
	// Named per run rather than reused: an active token's name is unique
	// per organization, so a fixed name would collide with the one a
	// previous run left behind until it expired.
	name := fmt.Sprintf("kbk-bootstrap-%s", time.Now().UTC().Format("20060102t150405z"))
	ttl := workingTokenTTL

	working, err := platformClient.Tokens.Mint(ctx, organizationID.String(), sdk.MintTokenInput{
		Name: name,
		// Inherits the platform credential's scopes: the work it covers
		// touches zones, entitlements, licenses and flags, which is very
		// nearly all of them, and enumerating them here would only drift.
		Scopes: nil,
		TTL:    &ttl,
	})
	if err != nil {
		return fmt.Errorf("mint working token: %w", err)
	}
	if working.Token == nil || *working.Token == "" {
		return fmt.Errorf("mint working token: %w", kbkprovisioning.ErrNoPlaintext)
	}

	defer revokeWorkingToken(ctx, platformClient, organizationID.String(), working)

	coreClient, err := sdk.NewClient(coreAPIURL, sdk.WithBearerToken(*working.Token))
	if err != nil {
		return fmt.Errorf("build core api client: %w", err)
	}

	return do(ctx, coreClient)
}

// configureDeployment creates the dogfooding configuration: the deployment
// zones, the entitlement groups and entitlements, the licence they hang off,
// and the flags.
//
// The preflight runs first and writes nothing: Configure replaces the catalog, and a
// Core that cannot carry that through -- one the kaiten release has not upgraded
// yet -- must fail this Job before anything changes, not halfway.
func configureDeployment(ctx context.Context, coreClient *sdk.Client, coreAPIURL string, organizationID uuid.UUID, zones []kbkbootstrap.Zone) error {
	if err := kbkbootstrap.RequireConvergenceSupport(ctx, &http.Client{Timeout: 30 * time.Second}, coreAPIURL); err != nil {
		return fmt.Errorf("preflight: %w", err)
	}

	if err := kbkbootstrap.Configure(ctx, coreClient, organizationID, zones); err != nil {
		return fmt.Errorf("configure dogfooding deployment: %w", err)
	}
	slog.InfoContext(ctx, "dogfooding configuration ready", "organizationId", organizationID)

	return nil
}

// revokeWorkingToken retires the run's token immediately rather than
// leaving it to expire. Logged rather than returned: the configuration has
// already succeeded or failed on its own terms by this point, and a
// leftover token expires within the hour regardless.
func revokeWorkingToken(ctx context.Context, platformClient *sdk.PlatformClient, organizationID string, working sdk.MintedToken) {
	if working.Slug == nil || *working.Slug == "" {
		slog.WarnContext(ctx, "working token has no slug, leaving it to expire", "name", working.Name)

		return
	}

	if err := platformClient.Tokens.Revoke(ctx, organizationID, *working.Slug); err != nil {
		slog.WarnContext(ctx, "could not revoke the working token, leaving it to expire",
			"name", working.Name, "error", err)
	}
}

// ensureIssuedTokens gives every consumer of this deployment a working
// credential: one reporter per declared fleet, plus saas-api's two -- the
// reader its demo-sandbox check evaluates flags with, and the writer its
// onboarding endpoint renames instances with.
//
// The zone list is kbkbootstrap's, the same one Configure creates the zones
// from, so adding a fleet is one entry there and nothing here. saas-api is
// named here rather than there because it is a consumer of the deployment,
// not part of its configuration.
func ensureIssuedTokens(
	ctx context.Context,
	cfg kbkBootstrapConfig,
	platformClient *sdk.PlatformClient,
	k8sClient kubernetes.Interface,
	organizationID string,
	zones []kbkbootstrap.Zone,
) error {
	params := kbkprovisioning.TokenParams{
		OrganizationID: organizationID,
		Store:          kbkprovisioning.NewSecretStore(k8sClient, cfg.namespace, cfg.issuedTokenSecretName),
		Minter:         platformClient.Tokens,
		Lister:         platformTokenLister{tokens: platformClient.Tokens},
		Revoker:        platformClient.Tokens,
		// Written out rather than left to the zero value, because nil is the
		// decision rather than an omission: EnsureToken decides what to do with
		// a credential by comparing the scopes kaiten reports against the ones
		// its spec asks for, and never calls a probe. The probe belongs to
		// RotateToken, which uses it to prove a freshly minted credential works
		// before it replaces one that serves.
		Probe: nil,
	}

	for _, spec := range issuedTokenSpecs(zones) {
		if _, err := kbkprovisioning.EnsureToken(ctx, params, spec); err != nil {
			return err
		}
	}

	return nil
}

// checkoutProvisioning tells whether this deployment provisions organizations
// from kaiten.sh's anonymous checkout: the setting saas-api's onboarding reads,
// which the chart gives this job too, so the writer it mints can do that work.
func checkoutProvisioning() bool {
	return strings.TrimSpace(os.Getenv("SAAS_API_ONBOARDING_CHECKOUT_ZONE_SLUG")) != ""
}

// issuedTokenSpecs is every credential this deployment issues: saas-api's two,
// and one reporter per declared fleet.
//
// One function rather than a list built at each call site, because both the
// bootstrap that mints them and the rotation that replaces them have to agree on
// the set -- and the fleet half of it comes from the fleet inventory both load
// (KAITEN_KBK_FLEETS), so adding a fleet stays one entry in the chart's `fleets`.
func issuedTokenSpecs(zones []kbkbootstrap.Zone) []kbkprovisioning.TokenSpec {
	specs := []kbkprovisioning.TokenSpec{
		kbkprovisioning.SaaSAPIToken(saasAPITokenKey),
		kbkprovisioning.WriterToken(saasAPIOnboardingTokenKey, checkoutProvisioning()),
		// KbK's own reporter: the Kaiten organization reports its usage to the
		// deployment it lives in (metered.self_report), with the same scopes a
		// fleet's reporter holds.
		kbkprovisioning.ZoneToken(kbkSelfTokenZone, false),
	}
	for _, zone := range zones {
		specs = append(specs, kbkprovisioning.ZoneToken(zone.Slug, zone.CustomerSessions))
	}

	return specs
}

// platformTokenLister adapts sdk-go's PlatformTokens to kbkprovisioning's
// TokenLister.
//
// It exists to flatten the wire model rather than to add behaviour: sdk.IssuedToken
// carries Slug and Scopes as pointers because the OpenAPI document marks them
// optional, and kbkprovisioning should decide what to do with a credential
// without also deciding what a nil slug means. Absent reads as empty here, which
// makes an unaddressable credential compare unequal to every spec and so get
// replaced -- the safe direction, since a credential nothing can revoke is a
// credential nothing can supersede either.
type platformTokenLister struct {
	tokens *sdk.PlatformTokens
}

func (l platformTokenLister) List(ctx context.Context, organizationID string) ([]kbkprovisioning.IssuedToken, error) {
	issued, err := l.tokens.List(ctx, organizationID)
	if err != nil {
		return nil, err
	}

	tokens := make([]kbkprovisioning.IssuedToken, 0, len(issued))
	for _, token := range issued {
		listed := kbkprovisioning.IssuedToken{Name: token.Name}
		if token.Slug != nil {
			listed.Slug = *token.Slug
		}
		if token.Scopes != nil {
			listed.Scopes = *token.Scopes
		}

		tokens = append(tokens, listed)
	}

	return tokens, nil
}

// tokenProbe answers "does this stored credential still work" with the
// cheapest call the credential's OWN scopes allow, which is why the call comes
// from the spec rather than being fixed here.
//
// One fixed probe call would not do. The onboarding writer holds no
// read:feature_flags, so probing it with a feature-flag list would be refused
// on every run, and every run would mint a replacement for a credential that
// was working -- one more non-expiring credential per helm upgrade, all of them
// in the platform credential's revocation cascade.
//
// The reverse mistake costs more, and has already been made: a probe that asks
// for LESS than the credential now needs passes forever, so a spec whose scopes
// widened never re-mints on an installation that already has a credential, and
// the consumer fails at request time instead. That is why the onboarding
// writer's probe follows its newest scope rather than its oldest; see
// kbkprovisioning.ProbeCall.
//
// A refusal means supersede the credential; any other failure means the API
// could not be asked, and minting on that would issue a duplicate every time
// KbK was briefly unreachable. A spec naming no call at all is the second
// kind: it is a programming error, and failing the run is better than probing
// with the wrong scopes and mis-reading the answer.
func tokenProbe(coreAPIURL string) kbkprovisioning.TokenProbe {
	return func(ctx context.Context, token string, call kbkprovisioning.ProbeCall) (bool, error) {
		client, err := sdk.NewClient(coreAPIURL, sdk.WithBearerToken(token))
		if err != nil {
			return false, fmt.Errorf("build probe client: %w", err)
		}

		switch call {
		case kbkprovisioning.ProbeFeatureFlags:
			_, err = client.FeatureFlags.List(ctx)
		case kbkprovisioning.ProbeInstances:
			_, err = client.Instances.List(ctx, nil)
		case kbkprovisioning.ProbeDeploymentZones:
			_, err = client.DeploymentZones.List(ctx)
		default:
			return false, fmt.Errorf("unsupported token probe %q", call)
		}
		if err != nil {
			var apiErr *sdk.Error
			if errors.As(err, &apiErr) &&
				(apiErr.StatusCode == http.StatusUnauthorized || apiErr.StatusCode == http.StatusForbidden) {
				return false, nil
			}

			return false, fmt.Errorf("probe with %s: %w", call, err)
		}

		return true, nil
	}
}

// newPlatformClient builds the Platform API client from a mounted credential.
//
// Plain strings rather than the config struct, because the local sibling of
// this command has its own config and the same two values.
func newPlatformClient(platformAPIURL, platformTokenFile string) (*sdk.PlatformClient, error) {
	token, err := secretfile.Read(platformTokenFile)
	if err != nil {
		return nil, fmt.Errorf("read platform credential from %s: %w", platformTokenFile, err)
	}
	if token == "" {
		return nil, fmt.Errorf("platform credential at %s is empty", platformTokenFile)
	}

	client, err := sdk.NewPlatformClient(platformAPIURL, sdk.WithBearerToken(token))
	if err != nil {
		return nil, fmt.Errorf("build platform api client: %w", err)
	}

	return client, nil
}

type kbkBootstrapConfig struct {
	coreAPIURL            string
	platformAPIURL        string
	platformTokenFile     string
	clerkKeyFile          string
	platformOrgHint       string
	namespace             string
	issuedTokenSecretName string
	identityConfigMapName string
}

// loadFleetInventory reads the fleets this installation serves.
//
// Standalone rather than a field on either config struct, because both the
// bootstrap and the rotation need it and they deliberately load different
// configs -- rotate uses loadCoreAdminConfig precisely so it does not require
// Clerk. The inventory is the one thing they genuinely share.
//
// Unset is valid and means no fleet reports here yet. See kbkbootstrap.ParseZones.
func loadFleetInventory() ([]kbkbootstrap.Zone, error) {
	zones, err := kbkbootstrap.ParseZones(os.Getenv("KAITEN_KBK_FLEETS"))
	if err != nil {
		return nil, fmt.Errorf("KAITEN_KBK_FLEETS: %w", err)
	}

	return zones, nil
}

func loadKbkBootstrapConfig() (kbkBootstrapConfig, error) {
	cfg := kbkBootstrapConfig{
		coreAPIURL:        os.Getenv("KAITEN_CORE_API_URL"),
		platformAPIURL:    os.Getenv("KAITEN_PLATFORM_API_URL"),
		platformTokenFile: os.Getenv("KAITEN_PLATFORM_TOKEN_FILE"),
		clerkKeyFile:      os.Getenv("KBK_CLERK_SECRET_KEY_FILE"),
		// Optional, and only consulted when no Clerk organization carries
		// the platform marker: the one-off adoption path for a deployment
		// whose organization predates the marker.
		platformOrgHint:       os.Getenv("KBK_CLERK_PLATFORM_ORG_HINT"),
		namespace:             os.Getenv("POD_NAMESPACE"),
		issuedTokenSecretName: envOrDefault("KAITEN_ISSUED_TOKEN_SECRET_NAME", "kaiten-issued-tokens"),
		identityConfigMapName: envOrDefault("KAITEN_PLATFORM_IDENTITY_CONFIGMAP_NAME", "kaiten-platform-identity"),
	}

	var missing []string
	for name, value := range map[string]string{
		"KAITEN_CORE_API_URL":        cfg.coreAPIURL,
		"KAITEN_PLATFORM_API_URL":    cfg.platformAPIURL,
		"KAITEN_PLATFORM_TOKEN_FILE": cfg.platformTokenFile,
		"KBK_CLERK_SECRET_KEY_FILE":  cfg.clerkKeyFile,
		"POD_NAMESPACE":              cfg.namespace,
	} {
		if value == "" {
			missing = append(missing, name)
		}
	}
	if len(missing) > 0 {
		// Sorted because map iteration is not: an operator comparing two
		// runs' logs should see the same list in the same order.
		slices.Sort(missing)

		return kbkBootstrapConfig{}, fmt.Errorf("missing required env vars: %v", missing)
	}

	return cfg, nil
}
