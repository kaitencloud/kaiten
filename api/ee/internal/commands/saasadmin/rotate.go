package saasadmin

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/spf13/cobra"
	"k8s.io/client-go/kubernetes"

	"github.com/kaitencloud/kaiten/api/ee/internal/commands/saasadmin/kbkprovisioning"
	"github.com/kaitencloud/kaiten/api/ee/internal/commands/saasadmin/svixprovisioning"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/kbkbootstrap"
)

// Defaults for the rotation, and the reasoning is the whole design:
//
//   - defaultPropagationWait is sized for a consumer in THIS cluster, which
//     reads its credential off a mounted Secret. The bound is the kubelet's
//     Secret sync period plus the consumer's own file poll (1 Hz for the
//     dogfooding reporter), so a couple of minutes is generous.
//
//   - it is NOT sized for a consumer in another cluster. A zone credential
//     travels Secret -> PushSecret (refreshInterval 1h in the chart) -> the
//     store -> that fleet's own ExternalSecret -> its kubelet -> its reporter.
//     Naming a wait long enough to cover that would be pretending to know
//     another cluster's refresh interval. Rotate those in two steps instead:
//     --skip-revoke now, `revoke-token` once the fleet is known to have turned
//     over. --remote-secret-id closes the first of those hops by observation.
const (
	defaultPropagationWait = 2 * time.Minute
	defaultRemoteTimeout   = 15 * time.Minute
	defaultRemoteInterval  = 15 * time.Second
	rotateTimeout          = 45 * time.Minute
)

type rotateOptions struct {
	tokenKey        string
	propagationWait time.Duration
	skipRevoke      bool
	organizationID  string

	remoteSecretID string
	remoteRoleARN  string
	remoteRegion   string
	remoteTimeout  time.Duration
	remoteInterval time.Duration
}

// buildRotateTokenCmd rotates one issued credential proactively.
//
// This is the command EnsureToken cannot be. EnsureToken probes the stored
// credential and returns when it works, so it can only replace one that is
// already broken -- which is right for a bootstrap that runs on every upgrade,
// and useless for a planned rotation. See kbkprovisioning.RotateToken for the
// ordering and why revoke-then-mint is the wrong shape.
func buildRotateTokenCmd() *cobra.Command {
	opts := rotateOptions{
		propagationWait: defaultPropagationWait,
		remoteTimeout:   defaultRemoteTimeout,
		remoteInterval:  defaultRemoteInterval,
	}

	cmd := &cobra.Command{
		Use:   "rotate-token",
		Short: "Proactively replace an issued credential: mint, publish, verify, then revoke the old one",
		Long: strings.TrimSpace(`
Replaces a working credential with a new one, in the only order that does not
break the fleet holding it:

  1. mint a replacement, under a name of its own
  2. probe it, BEFORE publishing -- a replacement the Core listener refuses
     must not overwrite a credential that works
  3. write it to the issued-token Secret, and record its slug so the next
     rotation can retire it
  4. read it back out of the Secret
  5. optionally, poll the remote copy until it holds the new value
  6. wait for consumers to pick it up
  7. revoke the superseded credential

Revoking first would 503 every gated create in the installation until
propagation caught up.

Step 6 is a wait and not a check: nothing in the Platform API reports when a
credential was last used, so "the fleet is using the new one" cannot be
observed from here. For a credential consumed inside this cluster the default
wait is generous. For a zone credential, whose path crosses a PushSecret and
another cluster's ExternalSecret, pass --skip-revoke and retire the old one
with 'revoke-token' once the fleet is known to have turned over.`),
		Args: cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			return runRotateToken(cmd.Context(), opts)
		},
	}

	cmd.Flags().StringVar(&opts.tokenKey, "token", "", "Which issued credential to rotate (required)")
	cmd.Flags().DurationVar(&opts.propagationWait, "propagation-wait", opts.propagationWait,
		"How long to wait after publishing before revoking the old credential")
	cmd.Flags().BoolVar(&opts.skipRevoke, "skip-revoke", false,
		"Publish the new credential and leave the old one alive, printing its slug for a later 'revoke-token'")
	cmd.Flags().StringVar(&opts.organizationID, "organization-id", "",
		"The platform organization id; read from the platform identity ConfigMap when omitted")
	cmd.Flags().StringVar(&opts.remoteSecretID, "remote-secret-id", "",
		"Secrets Manager secret the credential is pushed to; polled until it holds the new value")
	cmd.Flags().StringVar(&opts.remoteRoleARN, "remote-reader-role-arn", "",
		"IAM role to assume when reading --remote-secret-id")
	cmd.Flags().StringVar(&opts.remoteRegion, "remote-region", os.Getenv("AWS_REGION"), "AWS region for --remote-secret-id")
	cmd.Flags().DurationVar(&opts.remoteTimeout, "remote-timeout", opts.remoteTimeout,
		"How long to wait for the remote copy to hold the new credential")
	cmd.Flags().DurationVar(&opts.remoteInterval, "remote-interval", opts.remoteInterval, "How often to poll the remote copy")

	return cmd
}

// buildRevokeTokenCmd is the second half of a two-step rotation.
//
// Separate because the safe moment to revoke a zone credential is not knowable
// from inside a single command run: it is after another cluster has refreshed,
// which is that cluster's business. So rotate with --skip-revoke, watch the
// fleet, then run this.
func buildRevokeTokenCmd() *cobra.Command {
	var (
		slug           string
		organizationID string
	)

	cmd := &cobra.Command{
		Use:   "revoke-token",
		Short: "Revoke one organization-scoped credential by slug",
		Long: strings.TrimSpace(`
Retires a credential a previous 'rotate-token --skip-revoke' superseded.

The slug is what 'rotate-token' printed. It has to be, because there is no way
back to it: the Platform API's revoke takes a slug, it exposes no way to list
tokens, and the database keeps only a hash of the plaintext.`),
		Args: cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			if slug == "" {
				return errors.New("--slug is required")
			}

			cfg, err := loadCoreAdminConfig()
			if err != nil {
				return err
			}

			ctx, cancel := context.WithTimeout(cmd.Context(), time.Minute)
			defer cancel()

			platformClient, err := newPlatformClient(cfg.platformAPIURL, cfg.platformTokenFile)
			if err != nil {
				return err
			}

			if organizationID == "" {
				organizationID, err = resolveOrganizationID(ctx, cfg, "")
				if err != nil {
					return err
				}
			}

			if err := platformClient.Tokens.Revoke(ctx, organizationID, slug); err != nil {
				return fmt.Errorf("revoke token %q: %w", slug, err)
			}
			slog.InfoContext(ctx, "credential revoked", "slug", slug, "organizationId", organizationID)

			return nil
		},
	}

	cmd.Flags().StringVar(&slug, "slug", "", "Slug of the credential to revoke (required)")
	cmd.Flags().StringVar(&organizationID, "organization-id", "",
		"The platform organization id; read from the platform identity ConfigMap when omitted")

	return cmd
}

// coreAdminConfig is the subset of the bootstrap's environment an operator command
// needs: Core, the Platform API, the credential, and the two objects the bootstrap
// published. Deliberately not loadKbkBootstrapConfig -- that one requires the Clerk
// secret key, which neither a rotation nor a fleet registration has any use for and
// so should not be mounted for.
type coreAdminConfig struct {
	coreAPIURL            string
	platformAPIURL        string
	platformTokenFile     string
	namespace             string
	issuedTokenSecretName string
	identityConfigMapName string
}

func loadCoreAdminConfig() (coreAdminConfig, error) {
	cfg := coreAdminConfig{
		coreAPIURL:            os.Getenv("KAITEN_CORE_API_URL"),
		platformAPIURL:        os.Getenv("KAITEN_PLATFORM_API_URL"),
		platformTokenFile:     os.Getenv("KAITEN_PLATFORM_TOKEN_FILE"),
		namespace:             os.Getenv("POD_NAMESPACE"),
		issuedTokenSecretName: envOrDefault("KAITEN_ISSUED_TOKEN_SECRET_NAME", "kaiten-issued-tokens"),
		identityConfigMapName: envOrDefault("KAITEN_PLATFORM_IDENTITY_CONFIGMAP_NAME", "kaiten-platform-identity"),
	}

	var missing []string
	for name, value := range map[string]string{
		"KAITEN_CORE_API_URL":        cfg.coreAPIURL,
		"KAITEN_PLATFORM_API_URL":    cfg.platformAPIURL,
		"KAITEN_PLATFORM_TOKEN_FILE": cfg.platformTokenFile,
		"POD_NAMESPACE":              cfg.namespace,
	} {
		if value == "" {
			missing = append(missing, name)
		}
	}
	if len(missing) > 0 {
		slices.Sort(missing)

		return coreAdminConfig{}, fmt.Errorf("missing required env vars: %v", missing)
	}

	return cfg, nil
}

func runRotateToken(ctx context.Context, opts rotateOptions) error {
	zones, err := loadFleetInventory()
	if err != nil {
		return err
	}

	spec, err := specForKey(opts.tokenKey, zones)
	if err != nil {
		return err
	}

	cfg, err := loadCoreAdminConfig()
	if err != nil {
		return err
	}

	ctx, cancel := context.WithTimeout(ctx, rotateTimeout)
	defer cancel()

	k8sClient, err := svixprovisioning.NewInClusterClient()
	if err != nil {
		return fmt.Errorf("build kubernetes client: %w", err)
	}

	platformClient, err := newPlatformClient(cfg.platformAPIURL, cfg.platformTokenFile)
	if err != nil {
		return err
	}

	organizationID, err := resolveOrganizationID(ctx, cfg, opts.organizationID)
	if err != nil {
		return err
	}

	// Resolved before the literal rather than assigned into it afterwards: a nil
	// RemoteReader is the difference between observing the pushed copy and assuming
	// it, so it is a field worth seeing set to nothing on purpose.
	var remoteReader kbkprovisioning.RemoteReader
	if opts.remoteSecretID != "" {
		remoteReader = awsRemoteReader(opts)
	}

	params := kbkprovisioning.RotateParams{
		TokenParams: kbkprovisioning.TokenParams{
			OrganizationID: organizationID,
			Store:          kbkprovisioning.NewSecretStore(k8sClient, cfg.namespace, cfg.issuedTokenSecretName),
			Minter:         platformClient.Tokens,
			Lister:         platformTokenLister{tokens: platformClient.Tokens},
			Revoker:        platformClient.Tokens,
			Probe:          tokenProbe(cfg.coreAPIURL),
		},
		Now:             time.Now,
		Sleep:           sleepContext,
		PropagationWait: opts.propagationWait,
		SkipRevoke:      opts.skipRevoke,
		RemoteReader:    remoteReader,
		RemoteTimeout:   opts.remoteTimeout,
		RemoteInterval:  opts.remoteInterval,
	}

	rotation, rotateErr := kbkprovisioning.RotateToken(ctx, params, spec)

	// Reported either way. A rotation that minted and could not finish leaves a
	// credential whose slug is the only handle anyone has on it.
	reportRotation(ctx, spec, rotation)

	return rotateErr
}

func reportRotation(ctx context.Context, spec kbkprovisioning.TokenSpec, rotation kbkprovisioning.Rotation) {
	if rotation.NewSlug == "" && rotation.NewName == "" {
		return
	}

	slog.InfoContext(ctx, "rotation result",
		"token", spec.Key,
		"newName", rotation.NewName,
		"newSlug", rotation.NewSlug,
		"supersededSlug", rotation.SupersededSlug,
		"revoked", rotation.Revoked,
		"remoteVerified", rotation.RemoteVerified,
	)

	// Also on stdout, whatever the log level: the admin tools log at warn
	// unless LOG_LEVEL says otherwise, so the line above is usually not
	// written, and these slugs are an operator's only handle on the two
	// credentials -- including one minted by a run that then failed.
	fmt.Printf("\nRotation of %s: new credential %s (slug %s)", spec.Key, rotation.NewName, rotation.NewSlug)
	if rotation.SupersededSlug != "" {
		fmt.Printf(", superseded slug %s, revoked: %t", rotation.SupersededSlug, rotation.Revoked)
	}
	fmt.Println()

	if rotation.Revoked || rotation.SupersededSlug == "" {
		return
	}

	// Printed to stdout, not only logged: this slug is the input to the
	// 'revoke-token' run that finishes the job, and an operator should not have
	// to grep structured logs for it.
	fmt.Printf("\nThe superseded credential is still live: %s\n", rotation.NotRevokedBecause)
	fmt.Printf("Retire it once the fleet has turned over:\n\n  kaiten-admin-tools revoke-token --slug %s\n\n", rotation.SupersededSlug)
}

// specForKey resolves a --token value against the credentials this deployment
// actually issues, so a typo is an error naming the valid keys rather than a
// rotation of a credential nobody holds.
func specForKey(key string, zones []kbkbootstrap.Zone) (kbkprovisioning.TokenSpec, error) {
	specs := issuedTokenSpecs(zones)

	if key == "" {
		return kbkprovisioning.TokenSpec{}, fmt.Errorf("--token is required, one of: %s", strings.Join(specKeys(specs), ", "))
	}

	for _, spec := range specs {
		if spec.Key == key {
			return spec, nil
		}
	}

	return kbkprovisioning.TokenSpec{}, fmt.Errorf("unknown token %q, expected one of: %s", key, strings.Join(specKeys(specs), ", "))
}

func specKeys(specs []kbkprovisioning.TokenSpec) []string {
	keys := make([]string, 0, len(specs))
	for _, spec := range specs {
		keys = append(keys, spec.Key)
	}

	return keys
}

func resolveOrganizationID(ctx context.Context, cfg coreAdminConfig, override string) (string, error) {
	if override != "" {
		return override, nil
	}

	k8sClient, err := svixprovisioning.NewInClusterClient()
	if err != nil {
		return "", fmt.Errorf("build kubernetes client: %w", err)
	}

	return organizationIDFromIdentity(ctx, k8sClient, cfg)
}

func organizationIDFromIdentity(ctx context.Context, k8sClient kubernetes.Interface, cfg coreAdminConfig) (string, error) {
	_, organizationID, err := kbkprovisioning.ReadPlatformIdentity(ctx, k8sClient, cfg.namespace, cfg.identityConfigMapName)
	if err != nil {
		return "", fmt.Errorf("read the platform identity: %w", err)
	}

	return organizationID, nil
}

// awsRemoteReader reads the credential's remote copy: the Secrets Manager secret
// the chart's PushSecret writes and a standalone fleet's ExternalSecret reads.
//
// Same double-hop as the Svix root token when a role is named, and the pod's own
// identity when one is not.
func awsRemoteReader(opts rotateOptions) kbkprovisioning.RemoteReader {
	return func(ctx context.Context) (string, error) {
		return svixprovisioning.FetchRootToken(ctx, opts.remoteRegion, opts.remoteRoleARN, opts.remoteSecretID)
	}
}

// sleepContext waits, and stops waiting when the context is done. A rotation
// that ignored cancellation would revoke after an operator had already
// interrupted it.
func sleepContext(ctx context.Context, d time.Duration) error {
	timer := time.NewTimer(d)
	defer timer.Stop()

	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}
