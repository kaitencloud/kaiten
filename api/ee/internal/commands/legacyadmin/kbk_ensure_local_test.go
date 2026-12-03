package legacyadmin

import (
	"context"
	"errors"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/require"
	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/client-go/kubernetes/fake"

	"github.com/kaitencloud/kaiten/api/ee/internal/commands/legacyadmin/svixprovisioning"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/kbkbootstrap"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/http/server"
	"github.com/kaitencloud/kaiten/api/internal/kaiten"
	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
)

func TestKbkEnsureLocalUsesProcessLocalAuthenticatedRoutes(t *testing.T) {
	app, err := kaiten.New(kaiten.Options{})
	require.NoError(t, err)
	defer app.Close()
	core, platform := server.BootstrapHandlers(t.Context(), app)
	coreHTTP, platformHTTP := localHTTPClient(localCoreHost, core), localHTTPClient(localPlatformHost, platform)
	require.NoError(t, kbkbootstrap.RequireConvergenceSupport(t.Context(), coreHTTP, localCoreURL))
	contract, err := readLocalCoreContract(t.Context(), coreHTTP)
	require.NoError(t, err)
	require.NoError(t, svixprovisioning.ValidateCatalogSpec(contract, "com.kaiten.instance.v1.deployed", "com.kaiten.checkout_session.v1.completed"))

	// Missing credentials are rejected by the real middleware. The other
	// class, raw invalid credentials and caller-supplied JWTs cannot authorize.
	for _, tc := range []struct {
		client      *http.Client
		url, bearer string
		want        int
	}{
		{coreHTTP, localCoreURL + "/instances", "", 401},
		{coreHTTP, localCoreURL + "/instances", "ksm_synthetic", 401},
		{coreHTTP, localCoreURL + "/instances", "caller-supplied-JWT", 401},
		{platformHTTP, localPlatformURL + "/platform/me", "", 401},
		{platformHTTP, localPlatformURL + "/platform/me", "ksh_synthetic", 403},
		{coreHTTP, localCoreURL + "/platform/me", "", 401},
		{coreHTTP, "http://" + localCoreHost + "/dapr/subscribe", "", 404},
	} {
		req, err := http.NewRequestWithContext(t.Context(), http.MethodGet, tc.url, nil)
		require.NoError(t, err)
		if tc.bearer != "" {
			req.Header.Set("Authorization", "Bearer "+tc.bearer)
		}
		resp, err := tc.client.Do(req)
		require.NoError(t, err)
		require.NoError(t, resp.Body.Close())
		require.Equal(t, tc.want, resp.StatusCode, "%s with %q", tc.url, tc.bearer)
	}
	for _, url := range []string{localPlatformURL, "http://localhost/api", "https://" + localCoreHost + "/api"} {
		req, err := http.NewRequestWithContext(t.Context(), http.MethodGet, url, nil)
		require.NoError(t, err)
		_, err = coreHTTP.Do(req)
		require.ErrorContains(t, err, "invalid process-local request destination")
	}
}

type issuedInventoryStub struct {
	rows []sdk.IssuedToken
	err  error
}

func (s issuedInventoryStub) List(context.Context, string) ([]sdk.IssuedToken, error) {
	return s.rows, s.err
}

type resolverFunc func(context.Context, string) (context.Context, error)

func (f resolverFunc) Resolve(ctx context.Context, key string) (context.Context, error) {
	return f(ctx, key)
}

func TestLocalIssuedCredentialPreflight(t *testing.T) {
	t.Setenv("SAAS_API_ONBOARDING_CHECKOUT_ZONE_SLUG", "")
	cfg := kbkEnsureConfig{kbkBootstrapConfig: kbkBootstrapConfig{namespace: "test-namespace", issuedTokenSecretName: "issued"}}
	orgID, tokenID := uuid.New(), uuid.NewString()
	spec := issuedTokenSpecs(nil)[0]
	slug := "saas-api"
	valid := sdk.IssuedToken{Id: &tokenID, Name: spec.Key, Slug: &slug, Scopes: &spec.Scopes}
	wrong := valid
	wrongID := uuid.NewString()
	wrong.Id = &wrongID
	wrongScopes := valid
	scopes := []string{"read:organizations"}
	wrongScopes.Scopes = &scopes
	expiring := valid
	expires := time.Now().Add(time.Hour)
	expiring.ExpiresAt = &expires

	for _, tc := range []struct {
		name        string
		output      map[string][]byte
		inventory   issuedInventoryStub
		wantMissing int
		wantError   string
	}{
		{name: "first credentials", wantMissing: 3},
		{name: "reuse exact stored token", output: map[string][]byte{spec.Key: []byte("synthetic")}, inventory: issuedInventoryStub{rows: []sdk.IssuedToken{valid}}, wantMissing: 2},
		{name: "existing identity lost its output", inventory: issuedInventoryStub{rows: []sdk.IssuedToken{valid}}, wantError: "missing its issuer row or durable output"},
		{name: "output belongs to different issuer", output: map[string][]byte{spec.Key: []byte("synthetic")}, wantError: "missing its issuer row or durable output"},
		{name: "explicit empty key is not absent", output: map[string][]byte{spec.Key: nil}, wantError: "empty credential key"},
		{name: "valid token but wrong row ID", output: map[string][]byte{spec.Key: []byte("synthetic")}, inventory: issuedInventoryStub{rows: []sdk.IssuedToken{wrong}}, wantError: "invalid id"},
		{name: "row scopes do not match", output: map[string][]byte{spec.Key: []byte("synthetic")}, inventory: issuedInventoryStub{rows: []sdk.IssuedToken{wrongScopes}}, wantError: "exact scope set"},
		{name: "expiring token cannot serve", output: map[string][]byte{spec.Key: []byte("synthetic")}, inventory: issuedInventoryStub{rows: []sdk.IssuedToken{expiring}}, wantError: "expiry"},
		{name: "database unavailable", inventory: issuedInventoryStub{err: errors.New("unavailable")}, wantError: "unavailable"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			kube := fake.NewSimpleClientset(&corev1.Secret{ObjectMeta: metav1.ObjectMeta{Namespace: cfg.namespace, Name: cfg.issuedTokenSecretName}, Data: tc.output})
			resolver := resolverFunc(func(ctx context.Context, plaintext string) (context.Context, error) {
				require.Equal(t, "synthetic", plaintext)
				return principal.ContextWithPrincipal(ctx, &principal.Principal{Kind: principal.KindOrganization, OrganizationID: orgID, OrganizationTokenID: uuid.MustParse(tokenID), Scopes: spec.Scopes}), nil
			})
			missing, err := preflightIssuedTokens(t.Context(), cfg, kube, tc.inventory, orgID, resolver)
			if tc.wantError != "" {
				require.ErrorContains(t, err, tc.wantError)
				require.Empty(t, missing)
			} else {
				require.NoError(t, err)
				require.Len(t, missing, tc.wantMissing)
			}
			for _, a := range kube.Actions() {
				require.Equal(t, "get", a.GetVerb())
			}
		})
	}
}

func TestPublishIssuedTokenPreservesInstalledValue(t *testing.T) {
	kube := fake.NewSimpleClientset(&corev1.Secret{ObjectMeta: metav1.ObjectMeta{Namespace: "ns", Name: "state"}, Data: map[string][]byte{"credential": []byte("original")}})
	require.ErrorContains(t, svixprovisioning.PublishIssuedToken(t.Context(), kube, "ns", "state", "credential", "replacement"), "refusing to overwrite")
	got, err := svixprovisioning.ReadIssuedToken(t.Context(), kube, "ns", "state", "credential")
	require.NoError(t, err)
	require.Equal(t, "original", got)
}

func TestInitializedSvixMissingBindingFailsBeforeProviderAccess(t *testing.T) {
	cfg := kbkEnsureConfig{svix: svixBootstrapConfig{namespace: "ns", secretName: "svix", secretKey: "token", onboardingSecretKey: "signature"}}
	_, err := preflightLocalSvix(t.Context(), cfg, fake.NewSimpleClientset(), uuid.New(), false)
	require.ErrorContains(t, err, "restore the original Secret")
}

func TestLoadFleetRegistrationsMatchesChartContract(t *testing.T) {
	zones := []kbkbootstrap.Zone{{Slug: "demo"}}
	got, err := loadFleetRegistrations(`[{"ExternalOrganizationID":"org_demo","CustomerName":"Demo","DeploymentZoneSlug":"demo"}]`, zones)
	require.NoError(t, err)
	require.Len(t, got, 1)
	require.Equal(t, "org_demo", got[0].ExternalOrganizationID)
	for _, invalid := range []string{
		`null`,
		`[{}]`,
		`[] []`,
		`[{"ExternalOrganizationID":"org_demo","CustomerNmae":"Demo"}]`,
		`[{"ExternalOrganizationID":"org_demo","CustomerName":"Demo","DeploymentZoneSlug":"typo"}]`,
		`[{"ExternalOrganizationID":"org_demo","CustomerName":"Demo"},{"ExternalOrganizationID":"org_demo","CustomerName":"Other"}]`,
	} {
		_, err := loadFleetRegistrations(invalid, zones)
		require.Error(t, err, "%s", invalid)
	}
}
