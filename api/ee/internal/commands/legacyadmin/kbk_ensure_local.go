package legacyadmin

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"slices"
	"strings"

	"github.com/google/uuid"
	sdk "github.com/kaitencloud/sdk-go"
	k8serrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/client-go/kubernetes"

	"github.com/kaitencloud/kaiten/api/ee/internal/commands/legacyadmin/kbkprovisioning"
	"github.com/kaitencloud/kaiten/api/ee/internal/commands/legacyadmin/svixprovisioning"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/kbkbootstrap"
	"github.com/kaitencloud/kaiten/api/internal/admin"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/http/server"
	"github.com/kaitencloud/kaiten/api/internal/kaiten"
	"github.com/kaitencloud/kaiten/api/internal/modules/identity/createplatformtoken"
	"github.com/kaitencloud/kaiten/api/internal/modules/identity/listorganizationtokens"
	"github.com/kaitencloud/kaiten/api/internal/modules/identity/mintorganizationtoken"
	identityschema "github.com/kaitencloud/kaiten/api/internal/modules/identity/schema"
	"github.com/kaitencloud/kaiten/api/internal/modules/organization/ensureorganization"
	"github.com/kaitencloud/kaiten/api/internal/platform/auth"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
)

const (
	localPlatformTokenName = "kbk-bootstrap" // Existing DB name, independent of the Secret name/key.
	localCoreHost          = "kbk-core.invalid"
	localPlatformHost      = "kbk-platform.invalid"
	localCoreURL           = "http://" + localCoreHost + "/api"
	localPlatformURL       = "http://" + localPlatformHost + "/api"
)

type kbkEnsureConfig struct {
	kbkBootstrapConfig
	platformSecret string
	platformKey    string
	scopes         []string
	zones          []kbkbootstrap.Zone
	registrations  []kbkbootstrap.FleetRegistration
	svix           svixBootstrapConfig
	svixSpec       []byte
}

func loadKbkEnsureConfig() (kbkEnsureConfig, error) {
	cfg := kbkEnsureConfig{
		kbkBootstrapConfig: kbkBootstrapConfig{
			clerkKeyFile:          os.Getenv("KBK_CLERK_SECRET_KEY_FILE"),
			platformOrgHint:       os.Getenv("KBK_CLERK_PLATFORM_ORG_HINT"),
			namespace:             os.Getenv("POD_NAMESPACE"),
			issuedTokenSecretName: envOrDefault("KAITEN_ISSUED_TOKEN_SECRET_NAME", "kaiten-issued-tokens"),
			identityConfigMapName: envOrDefault("KAITEN_PLATFORM_IDENTITY_CONFIGMAP_NAME", "kaiten-platform-identity"),
		},
		platformSecret: os.Getenv("KAITEN_PLATFORM_CREDENTIAL_SECRET_NAME"),
		platformKey:    os.Getenv("KAITEN_PLATFORM_CREDENTIAL_SECRET_KEY"),
		scopes:         splitUniqueNonEmpty(os.Getenv("KAITEN_PLATFORM_CREDENTIAL_SCOPES")),
	}
	if cfg.clerkKeyFile == "" || cfg.namespace == "" || cfg.platformSecret == "" || cfg.platformKey == "" || len(cfg.scopes) == 0 {
		return kbkEnsureConfig{}, errors.New("--ensure-local requires POD_NAMESPACE, KBK_CLERK_SECRET_KEY_FILE and KAITEN_PLATFORM_CREDENTIAL_SECRET_NAME/_KEY/_SCOPES")
	}
	if err := scope.ValidateScopes(cfg.scopes); err != nil {
		return kbkEnsureConfig{}, fmt.Errorf("KAITEN_PLATFORM_CREDENTIAL_SCOPES: %w", err)
	}
	var err error
	cfg.svix, err = loadSvixBootstrapConfig()
	if err != nil {
		return kbkEnsureConfig{}, err
	}
	callback, err := url.Parse(cfg.svix.onboardingURL)
	if err != nil || callback.Hostname() == "" || (callback.Scheme != "https" && callback.Scheme != "http") || callback.User != nil || callback.Fragment != "" {
		return kbkEnsureConfig{}, errors.New("SVIX_ONBOARDING_URL must be an absolute HTTP(S) delivery URL without credentials or a fragment")
	}
	if cfg.svix.secretKey == cfg.svix.onboardingSecretKey ||
		cfg.platformSecret == cfg.issuedTokenSecretName || cfg.platformSecret == cfg.svix.secretName || cfg.issuedTokenSecretName == cfg.svix.secretName {
		return kbkEnsureConfig{}, errors.New("--ensure-local requires distinct output Secrets and Svix keys")
	}
	if cfg.svix.openapiSpecURL != "" {
		return kbkEnsureConfig{}, errors.New("--ensure-local does not use SVIX_OPENAPI_SPEC_URL; use SVIX_OPENAPI_SPEC_FILE")
	}
	if file := os.Getenv("SVIX_OPENAPI_SPEC_FILE"); file != "" {
		cfg.svixSpec, err = os.ReadFile(file)
		if err != nil {
			return kbkEnsureConfig{}, fmt.Errorf("read SVIX_OPENAPI_SPEC_FILE: %w", err)
		}
		if err := svixprovisioning.ValidateCatalogSpec(cfg.svixSpec); err != nil {
			return kbkEnsureConfig{}, fmt.Errorf("SVIX_OPENAPI_SPEC_FILE: %w", err)
		}
	}
	cfg.zones, err = loadFleetInventory()
	if err != nil {
		return kbkEnsureConfig{}, err
	}
	for _, zone := range cfg.zones {
		if zone.Slug == kbkSelfTokenZone {
			return kbkEnsureConfig{}, fmt.Errorf("KAITEN_KBK_FLEETS: %q is reserved for the vendor's own reporter", zone.Slug)
		}
	}
	cfg.registrations, err = loadFleetRegistrations(os.Getenv("KAITEN_KBK_FLEET_REGISTRATIONS"), cfg.zones)
	if err != nil {
		return kbkEnsureConfig{}, fmt.Errorf("KAITEN_KBK_FLEET_REGISTRATIONS: %w", err)
	}

	// A newly created parent must be capable of issuing all the declared
	// consumers. Detect missing scope before issuing any durable credential.
	required := []string{ensureorganization.RequiredScope, listorganizationtokens.RequiredScope, mintorganizationtoken.RequiredScope,
		"write:deployment_zones", "write:entitlements", "write:licenses", "write:feature_flags", "write:instances", "write:customers"}
	for _, spec := range issuedTokenSpecs(cfg.zones) {
		required = append(required, spec.Scopes...)
	}
	for _, want := range required {
		if !scope.HasScope(cfg.scopes, want) {
			return kbkEnsureConfig{}, fmt.Errorf("KAITEN_PLATFORM_CREDENTIAL_SCOPES is missing required scope %q", want)
		}
	}
	return cfg, nil
}

// The JSON wire shape is precisely kbkbootstrap.FleetRegistration, including
// optional RFC3339 StartLicenseDate and EndLicenseDate. No registration and []
// both mean there are no fleets to register, independent of the zone inventory.
func loadFleetRegistrations(raw string, zones []kbkbootstrap.Zone) ([]kbkbootstrap.FleetRegistration, error) {
	if strings.TrimSpace(raw) == "" {
		return nil, nil
	}
	var registrations []kbkbootstrap.FleetRegistration
	dec := json.NewDecoder(strings.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&registrations); err != nil {
		return nil, err
	}
	if registrations == nil || dec.Decode(new(any)) != io.EOF {
		return nil, errors.New("expected a JSON list of fleet registrations")
	}
	seen := map[uuid.UUID]bool{}
	for i := range registrations {
		r := &registrations[i]
		r.ExternalOrganizationID = strings.TrimSpace(r.ExternalOrganizationID)
		r.OrganizationID = strings.TrimSpace(r.OrganizationID)
		r.DeploymentZoneSlug = strings.TrimSpace(r.DeploymentZoneSlug)
		id, err := registrationID(*r)
		if err != nil || strings.TrimSpace(r.CustomerName) == "" {
			return nil, fmt.Errorf("registration %d requires a valid organization identifier and CustomerName", i)
		}
		if seen[id] {
			return nil, fmt.Errorf("duplicate fleet registration for %s", id)
		}
		seen[id] = true
		if r.DeploymentZoneSlug != "" && !slices.ContainsFunc(zones, func(z kbkbootstrap.Zone) bool { return z.Slug == r.DeploymentZoneSlug }) {
			return nil, fmt.Errorf("registration %d names an undeclared zone %q", i, r.DeploymentZoneSlug)
		}
		if !r.StartLicenseDate.IsZero() && !r.EndLicenseDate.IsZero() && !r.EndLicenseDate.After(r.StartLicenseDate) {
			return nil, fmt.Errorf("registration %d has an invalid licence window", i)
		}
	}
	return registrations, nil
}

func runKbkEnsureLocal(ctx context.Context) error {
	cfg, err := loadKbkEnsureConfig()
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, kbkBootstrapTimeout)
	defer cancel()

	app, closeApp, err := admin.OpenBootstrapApplication(ctx)
	if err != nil {
		return err
	}
	defer closeApp()
	kube, err := svixprovisioning.NewInClusterClient()
	if err != nil {
		return fmt.Errorf("build kubernetes client: %w", err)
	}
	core, platform := server.BootstrapHandlers(ctx, app)
	coreHTTP, platformHTTP := localHTTPClient(localCoreHost, core), localHTTPClient(localPlatformHost, platform)

	if err := kbkbootstrap.RequireConvergenceSupport(ctx, coreHTTP, localCoreURL); err != nil {
		return fmt.Errorf("local Core contract: %w", err)
	}
	org, fresh, err := preflightVendorIdentity(ctx, cfg, kube, app.InProcess())
	if err != nil {
		return err
	}
	platformPlain, err := checkPlatformCredential(ctx, cfg, kube, app.InProcess(), fresh)
	if err != nil {
		return err
	}
	if fresh {
		if cfg.svixSpec == nil {
			cfg.svixSpec, err = readLocalCoreContract(ctx, coreHTTP)
			if err != nil {
				return err
			}
		}
		if err := svixprovisioning.ValidateCatalogSpec(cfg.svixSpec, cfg.svix.onboardingEventTypes...); err != nil {
			return fmt.Errorf("Svix catalog: %w", err)
		}
		// An issued output is never carried forward into another identity.
		for _, spec := range issuedTokenSpecs(cfg.zones) {
			token, err := svixprovisioning.ReadIssuedToken(ctx, kube, cfg.namespace, cfg.issuedTokenSecretName, spec.Key)
			if err != nil {
				return err
			}
			if token != "" {
				return fmt.Errorf("vendor identity is absent but issued token %q already exists", spec.Key)
			}
		}
	}
	svixPlan, err := preflightLocalSvix(ctx, cfg, kube, org.ID, fresh)
	if err != nil {
		return err
	}

	if fresh {
		clerkOrg, err := ensurePlatformClerkOrganization(ctx, cfg.kbkBootstrapConfig)
		if err != nil {
			return err
		}
		org.ExternalID, org.Name = clerkOrg.ID, clerkOrg.Name
	} else if err := verifyVendorClerk(ctx, cfg, org.ExternalID); err != nil {
		return err
	}
	for _, r := range cfg.registrations {
		id, _ := registrationID(r)
		if id == org.ID || (r.ExternalOrganizationID != "" && r.ExternalOrganizationID == org.ExternalID) {
			return errors.New("fleet registration cannot target the vendor organization")
		}
	}

	if platformPlain == "" {
		minted, err := app.InProcess().CreatePlatformToken(ctx, &createplatformtoken.Command{Name: localPlatformTokenName, Scopes: cfg.scopes})
		if err != nil {
			return fmt.Errorf("issue first platform credential: %w", err)
		}
		platformPlain = minted.Value
		if err := svixprovisioning.PublishIssuedToken(ctx, kube, cfg.namespace, cfg.platformSecret, cfg.platformKey, platformPlain); err != nil {
			return err
		}
	}
	client, err := sdk.NewPlatformClient(localPlatformURL, sdk.WithHTTPClient(platformHTTP), sdk.WithBearerToken(platformPlain))
	if err != nil {
		return err
	}
	if fresh {
		ensured, err := client.Organizations.Ensure(ctx, sdk.EnsureOrganizationInput{ExternalID: org.ExternalID, Name: &org.Name})
		if err != nil {
			return fmt.Errorf("ensure vendor organization: %w", err)
		}
		org.ID, err = uuid.Parse(ensured.Id)
		if err != nil || org.ID == uuid.Nil || ensured.ExternalId != org.ExternalID {
			return errors.New("Core returned an invalid vendor identity")
		}
	} else {
		resolved, err := client.Organizations.Get(ctx, org.ID.String())
		if err != nil {
			return fmt.Errorf("read vendor organization: %w", err)
		}
		if resolved.Id != org.ID.String() || resolved.ExternalId != org.ExternalID {
			return errors.New("Platform vendor identity does not match the saved binding")
		}
	}
	users, tokens := app.AuthorizationResolvers()
	resolver := auth.NewOrganizationCredentials(nil, app.OrganizationTokenValidator(), nil, users, tokens)
	missing, err := preflightIssuedTokens(ctx, cfg, kube, client.Tokens, org.ID, resolver)
	if err != nil {
		return err
	}

	if err := withLocalWorkingToken(ctx, client, coreHTTP, org.ID, func(core *sdk.Client) error {
		if fresh {
			if err := kbkbootstrap.Configure(ctx, core, org.ID, cfg.zones); err != nil {
				return fmt.Errorf("initialize vendor catalogue: %w", err)
			}
		} else if err := verifyInitializedVendor(ctx, core, org.ID, cfg.zones); err != nil {
			return err
		}
		return ensureFleetRegistrations(ctx, core, cfg)
	}); err != nil {
		return err
	}

	for _, spec := range missing {
		minted, err := client.Tokens.Mint(ctx, org.ID.String(), sdk.MintTokenInput{Name: spec.Key, Scopes: spec.Scopes})
		if err != nil {
			return fmt.Errorf("issue first token %q: %w", spec.Key, err)
		}
		if err := verifyIssuedCredential(ctx, resolver, org.ID, spec, dereference(minted.Token), sdk.IssuedToken{
			Name: minted.Name, Id: minted.Id, Slug: minted.Slug, Scopes: minted.Scopes, ExpiresAt: minted.ExpiresAt, RevokedAt: minted.RevokedAt,
		}); err != nil {
			return err
		}
		if err := svixprovisioning.PublishIssuedToken(ctx, kube, cfg.namespace, cfg.issuedTokenSecretName, spec.Key, *minted.Token); err != nil {
			return err
		}
	}
	if err := svixPlan.ensure(ctx, cfg, kube, org.ID); err != nil {
		return err
	}
	if fresh {
		return kbkprovisioning.PublishFirstPlatformIdentity(ctx, kube, cfg.namespace, cfg.identityConfigMapName, org.ExternalID, org.ID.String())
	}
	return nil
}

// Use the running binary's own Core contract, not the serving API. A packaged
// contract override can be supplied if the deployment has a separate catalog.
func readLocalCoreContract(ctx context.Context, client *http.Client) ([]byte, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, localCoreURL+"/openapi.json", nil)
	if err != nil {
		return nil, err
	}
	response, err := client.Do(request)
	if err != nil {
		return nil, fmt.Errorf("read local Core webhook contract: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("read local Core webhook contract: status %d", response.StatusCode)
	}
	body, err := io.ReadAll(response.Body)
	if err != nil {
		return nil, fmt.Errorf("read local Core webhook contract: %w", err)
	}
	return body, nil
}

type localRoundTripper struct {
	host    string
	handler http.Handler
}

func (t localRoundTripper) RoundTrip(req *http.Request) (*http.Response, error) {
	defer func() {
		if req.Body != nil {
			_ = req.Body.Close()
		}
	}()
	if err := req.Context().Err(); err != nil {
		return nil, err
	}
	if req.URL.Scheme != "http" || req.URL.Host != t.host || req.Host != t.host {
		return nil, errors.New("invalid process-local request destination")
	}
	r := req.Clone(req.Context())
	r.RequestURI = req.URL.RequestURI()
	w := httptest.NewRecorder()
	t.handler.ServeHTTP(w, r)
	return w.Result(), nil
}

func localHTTPClient(host string, handler http.Handler) *http.Client {
	return &http.Client{Transport: localRoundTripper{host, handler}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
}

func withLocalWorkingToken(ctx context.Context, platform *sdk.PlatformClient, coreHTTP *http.Client, id uuid.UUID, do func(*sdk.Client) error) error {
	ttl := workingTokenTTL
	token, err := platform.Tokens.Mint(ctx, id.String(), sdk.MintTokenInput{Name: "kbk-bootstrap-" + uuid.NewString(), TTL: &ttl})
	if err != nil {
		return fmt.Errorf("mint short-lived bootstrap working token: %w", err)
	}
	defer revokeWorkingToken(ctx, platform, id.String(), token)
	if dereference(token.Token) == "" {
		return kbkprovisioning.ErrNoPlaintext
	}
	client, err := sdk.NewClient(localCoreURL, sdk.WithHTTPClient(coreHTTP), sdk.WithBearerToken(*token.Token))
	if err != nil {
		return err
	}
	return do(client)
}

func dereference[T any](ptr *T) (zero T) {
	if ptr != nil {
		return *ptr
	}
	return zero
}

// Check the published pair against the local issuer before calling any provider.
// A nonempty database with no identity ConfigMap is ambiguous, not a fresh start.
func preflightVendorIdentity(ctx context.Context, cfg kbkEnsureConfig, kube kubernetes.Interface, app kaiten.InProcess) (vendorIdentity, bool, error) {
	configMap, readErr := kube.CoreV1().ConfigMaps(cfg.namespace).Get(ctx, cfg.identityConfigMapName, metav1.GetOptions{})
	if readErr != nil && !k8serrors.IsNotFound(readErr) {
		return vendorIdentity{}, false, fmt.Errorf("read vendor identity: %w", readErr)
	}
	rows, err := app.ListOrganizations(ctx)
	if err != nil {
		return vendorIdentity{}, false, err
	}
	if k8serrors.IsNotFound(readErr) {
		if len(rows) != 0 {
			return vendorIdentity{}, false, errors.New("issuer has organizations but no durable vendor identity; restore the original ConfigMap, do not re-bootstrap")
		}
		return vendorIdentity{}, true, nil
	}
	externalID := configMap.Data[kbkprovisioning.PlatformIdentityExternalIDKey]
	id, err := uuid.Parse(configMap.Data[kbkprovisioning.PlatformIdentityOrgIDKey])
	if err == nil && id != uuid.Nil && externalID != "" {
		for _, row := range rows {
			if row.ID == id && row.ExternalID == externalID {
				return vendorIdentity{ID: id, ExternalID: externalID, Name: row.Name}, false, nil
			}
		}
	}
	return vendorIdentity{}, false, errors.New("durable vendor identity does not exactly match the issuer database")
}

type vendorIdentity struct {
	ID               uuid.UUID
	ExternalID, Name string
}

func checkPlatformCredential(ctx context.Context, cfg kbkEnsureConfig, kube kubernetes.Interface, app kaiten.InProcess, fresh bool) (string, error) {
	plaintext, err := svixprovisioning.ReadIssuedToken(ctx, kube, cfg.namespace, cfg.platformSecret, cfg.platformKey)
	if err != nil {
		return "", err
	}
	rows, err := app.ListPlatformTokens(ctx)
	if err != nil {
		return "", err
	}
	if plaintext == "" {
		if !fresh || slices.ContainsFunc(rows, func(row identityschema.PlatformToken) bool { return row.Name == localPlatformTokenName }) {
			return "", errors.New("missing durable platform credential; restore the original Secret, no rotation performed")
		}
		return "", nil
	}
	id, held, valid := app.ValidatePlatformToken(ctx, plaintext)
	if valid && id != uuid.Nil && exactScopes(held, cfg.scopes) {
		for _, row := range rows {
			if row.ID == id && row.Name == localPlatformTokenName && row.ExpiresAt == nil && row.RevokedAt == nil && exactScopes(row.Scopes, cfg.scopes) {
				return plaintext, nil
			}
		}
	}
	return "", errors.New("stored platform credential has an invalid identity, expiry or exact scope set; no rotation performed")
}

func exactScopes(held, want []string) bool {
	a, b := slices.Clone(held), slices.Clone(want)
	slices.Sort(a)
	slices.Sort(b)
	return slices.Equal(a, b)
}
