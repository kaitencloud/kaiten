package svixprovisioning

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"

	svix "github.com/svix/svix-webhooks/go"
	"github.com/svix/svix-webhooks/go/internalapi"
	"github.com/svix/svix-webhooks/go/models"
)

// managementServerHost is the global endpoint for Svix's organization
// management API (environment create/list/etc). It is NOT region-specific -
// unlike per-environment tokens, which self-route to their region's API host
// (https://api.<region>.svix.com) based on a suffix encoded in the token.
const managementServerHost = "api.svix.com"

// userAgentSuffix identifies this client in Svix's management API logs. A
// package-level var (rather than a const) so it can be passed as the
// internalapi.New userAgentSuffix *string parameter.
var userAgentSuffix = "kaiten-svix-bootstrap"

// EnsureEnvironment returns the environment named name, creating it (type:
// development|production) if it doesn't already exist. Idempotent: lists
// existing environments first and matches by name, since the management API
// has no "get or create" endpoint and environment names aren't unique-
// constrained server-side.
func EnsureEnvironment(ctx context.Context, rootToken, name, envType string) (*models.EnvironmentModelOut, error) {
	mgmt, err := internalapi.New(rootToken, &url.URL{Scheme: "https", Host: managementServerHost}, false, &userAgentSuffix)
	if err != nil {
		return nil, fmt.Errorf("create svix management client: %w", err)
	}

	existing, err := findEnvironmentByName(ctx, mgmt, name)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		return existing, nil
	}

	return createEnvironment(ctx, mgmt, name, envType)
}

// RequireAbsentEnvironment never equates an existing, unreadable token with
// the absence of a token. Svix Management cannot list tokens in an environment.
func RequireAbsentEnvironment(ctx context.Context, rootToken, name string) error {
	mgmt, err := internalapi.New(rootToken, &url.URL{Scheme: "https", Host: managementServerHost}, false, &userAgentSuffix)
	if err != nil {
		return fmt.Errorf("create svix management client: %w", err)
	}
	return requireAbsentEnvironment(ctx, mgmt, name)
}

func requireAbsentEnvironment(ctx context.Context, mgmt *internalapi.InternalSvix, name string) error {
	existing, err := findEnvironmentByName(ctx, mgmt, name)
	if err != nil {
		return err
	}
	if existing != nil {
		return fmt.Errorf("Svix environment %q already exists without a durable runtime token; restore its original Secret", name)
	}
	return nil
}

// CreateFirstEnvironment refuses to adopt an existing environment. Legacy
// EnsureEnvironment has different semantics and remains unchanged.
func CreateFirstEnvironment(ctx context.Context, rootToken, name, envType string) (*models.EnvironmentModelOut, error) {
	mgmt, err := internalapi.New(rootToken, &url.URL{Scheme: "https", Host: managementServerHost}, false, &userAgentSuffix)
	if err != nil {
		return nil, fmt.Errorf("create svix management client: %w", err)
	}
	if err := requireAbsentEnvironment(ctx, mgmt, name); err != nil {
		return nil, err
	}
	return createEnvironment(ctx, mgmt, name, envType)
}

func createEnvironment(ctx context.Context, mgmt *internalapi.InternalSvix, name, envType string) (*models.EnvironmentModelOut, error) {
	idempotencyKey := "svix-bootstrap-create-" + name
	created, err := mgmt.Management.Environment.Create(ctx, models.EnvironmentModelIn{
		Name: name,
		Type: models.EnvironmentType(envType),
	}, &internalapi.ManagementEnvironmentCreateOptions{IdempotencyKey: &idempotencyKey})
	if err != nil {
		return nil, fmt.Errorf("create svix environment %q: %w", name, err)
	}
	return created, nil
}

func findEnvironmentByName(ctx context.Context, mgmt *internalapi.InternalSvix, name string) (*models.EnvironmentModelOut, error) {
	var iterator *string
	for {
		page, err := mgmt.Management.Environment.List(ctx, &internalapi.ManagementEnvironmentListOptions{Iterator: iterator})
		if err != nil {
			return nil, fmt.Errorf("list svix environments: %w", err)
		}
		for i := range page.Data {
			if page.Data[i].Name == name {
				return &page.Data[i], nil
			}
		}
		if page.Done || page.Iterator == nil {
			return nil, nil
		}
		iterator = page.Iterator
	}
}

// MintEnvironmentToken creates a new API token for the given environment.
// There is no endpoint to read back an existing token's value (the
// management API's token Read is intentionally write-only after creation),
// so callers must avoid minting a new one on every run themselves - see
// ExistingTokenFromSecret in k8s.go, which is how this stays idempotent.
func MintEnvironmentToken(ctx context.Context, rootToken, environmentID, tokenName string) (string, error) {
	mgmt, err := internalapi.New(rootToken, &url.URL{Scheme: "https", Host: managementServerHost}, false, &userAgentSuffix)
	if err != nil {
		return "", fmt.Errorf("create svix management client: %w", err)
	}

	idempotencyKey := "svix-bootstrap-token-" + environmentID
	out, err := mgmt.Management.Authentication.CreateApiToken(ctx, environmentID, models.ApiTokenIn{
		Name: tokenName,
	}, &internalapi.ManagementAuthenticationCreateApiTokenOptions{IdempotencyKey: &idempotencyKey})
	if err != nil {
		return "", fmt.Errorf("mint svix api token for environment %q: %w", environmentID, err)
	}
	return out.Token, nil
}

// onboardingEndpointUID identifies the endpoint EnsureOnboardingEndpoint
// manages, so reruns find the same endpoint by Uid instead of creating
// duplicates (Svix has no "create endpoint if not exists" of its own,
// unlike Application.GetOrCreate).
const onboardingEndpointUID = "kaiten-onboarding"

// EnsureOnboardingEndpoint ensures appID (the Kaiten org's own Svix
// Application within this environment - get-or-created by Uid, idempotent)
// has an endpoint subscribed to eventTypes at deliverURL. Returns the
// endpoint's id.
func EnsureOnboardingEndpoint(ctx context.Context, envToken, appID, deliverURL string, eventTypes []string) (string, error) {
	client, err := svix.New(envToken, nil)
	if err != nil {
		return "", fmt.Errorf("create svix client: %w", err)
	}

	app, err := client.Application.GetOrCreate(ctx, models.ApplicationIn{
		Name: "Kaiten (internal)",
		Uid:  &appID,
	}, nil)
	if err != nil {
		return "", fmt.Errorf("get-or-create svix application %q: %w", appID, err)
	}

	existing, err := findEndpointByUID(ctx, client, app.Id, onboardingEndpointUID)
	if err != nil {
		return "", err
	}
	if existing != nil {
		return reconcileOnboardingEndpoint(ctx, client, app.Id, existing, deliverURL, eventTypes)
	}

	uid := onboardingEndpointUID
	ep := models.EndpointIn{
		Url: deliverURL,
		Uid: &uid,
	}
	if len(eventTypes) > 0 {
		ep.FilterTypes = eventTypes
	}
	created, err := client.Endpoint.Create(ctx, app.Id, ep, nil)
	if err != nil {
		return "", fmt.Errorf("create svix endpoint for application %q: %w", appID, err)
	}
	return created.Id, nil
}

// reconcileOnboardingEndpoint brings an endpoint that already exists back in
// line with the URL and event types it is supposed to have, and returns its id.
//
// # Why this is not a no-op return
//
// This function used to be one: finding the endpoint by Uid meant the work was
// done. That made both of its inputs write-once. The endpoint is created on the
// first bootstrap of an installation and never again, so changing
// bootstrap.svix.onboardingEventTypes or bootstrap.svix.onboardingURL in the
// chart afterwards changed a rendered value and nothing else -- the live
// endpoint kept the filter and the URL it was born with, and the chart said one
// thing while Svix did another.
//
// That is worse than an ordinary stale setting, because the failure is silent in
// both directions. A filter left on an event type kaiten no longer emits
// delivers nothing and reports nothing: no error, no failed delivery in Svix's
// dashboard, just an onboarding that never happens. And a filter left on one
// kaiten DOES still emit keeps working, which is how the setting can be wrong
// for a long time without anyone noticing.
//
// It matters now because moving onboarding from instance.v1.created to
// instance.v1.deployed is exactly that edit on installations whose endpoint
// already exists -- including every one already running.
//
// # Only what this function owns
//
// Url and FilterTypes, and only when they differ. Everything else an operator
// may have set on the endpoint in Svix's dashboard -- description, rate limits,
// channels, headers -- is left alone, because EndpointUpdate replaces the whole
// object and sending a zero value for a field this code has no opinion about
// would clear it. The Uid is resent for the same reason: it is the handle the
// next run finds this endpoint by, and dropping it would orphan the endpoint and
// make the following bootstrap create a second one.
func reconcileOnboardingEndpoint(
	ctx context.Context,
	client *svix.Svix,
	appID string,
	existing *models.EndpointOut,
	deliverURL string,
	eventTypes []string,
) (string, error) {
	if existing.Url == deliverURL && sameEventTypes(existing.FilterTypes, eventTypes) {
		return existing.Id, nil
	}

	uid := onboardingEndpointUID
	update := models.EndpointUpdate{
		Url: deliverURL,
		Uid: &uid,
	}
	if len(eventTypes) > 0 {
		update.FilterTypes = eventTypes
	}

	updated, err := client.Endpoint.Update(ctx, appID, existing.Id, update)
	if err != nil {
		return "", fmt.Errorf("update svix endpoint %q for application %q: %w", existing.Id, appID, err)
	}

	return updated.Id, nil
}

// sameEventTypes reports whether the endpoint is already subscribed to exactly
// eventTypes, order-insensitively -- Svix does not promise to return
// filterTypes in the order they were sent, and reordering is not a change worth
// a write.
//
// An empty eventTypes means "subscribed to everything", which is what Svix
// stores as no filter at all, so it matches an endpoint with none.
func sameEventTypes(current, want []string) bool {
	if len(current) != len(want) {
		return false
	}

	remaining := make(map[string]int, len(current))
	for _, eventType := range current {
		remaining[eventType]++
	}

	for _, eventType := range want {
		if remaining[eventType] == 0 {
			return false
		}
		remaining[eventType]--
	}

	return true
}

func findEndpointByUID(ctx context.Context, client *svix.Svix, appID, uid string) (*models.EndpointOut, error) {
	var iterator *string
	for {
		page, err := client.Endpoint.List(ctx, appID, &svix.EndpointListOptions{Iterator: iterator})
		if err != nil {
			return nil, fmt.Errorf("list svix endpoints for application %q: %w", appID, err)
		}
		for i := range page.Data {
			if page.Data[i].Uid != nil && *page.Data[i].Uid == uid {
				return &page.Data[i], nil
			}
		}
		if page.Done || page.Iterator == nil {
			return nil, nil
		}
		iterator = page.Iterator
	}
}

// FetchEndpointSecret returns the endpoint's signing secret. Unlike a
// management API token, this is freely re-readable at any time (not
// write-once), so it's safe - and necessary for drift detection - to call
// on every run of the legacy bootstrap.
// VerifyOnboardingEndpoint proves the saved runtime token accesses the correct
// app and endpoint without creating or changing anything in a wrong environment.
func VerifyOnboardingEndpoint(ctx context.Context, envToken, appID, deliverURL string, eventTypes []string) (string, error) {
	client, err := svix.New(envToken, nil)
	if err != nil {
		return "", fmt.Errorf("create svix client: %w", err)
	}
	app, err := client.Application.Get(ctx, appID)
	if err != nil {
		return "", fmt.Errorf("verify vendor Svix application: %w", err)
	}
	if app.Uid == nil || *app.Uid != appID || app.Id == "" {
		return "", errors.New("vendor Svix application UID mismatch")
	}
	endpoint, err := findEndpointByUID(ctx, client, app.Id, onboardingEndpointUID)
	if err != nil {
		return "", err
	}
	if endpoint == nil || endpoint.Id == "" || endpoint.Url != deliverURL || !sameEventTypes(endpoint.FilterTypes, eventTypes) {
		return "", errors.New("vendor Svix endpoint does not match the configured URL and event types")
	}
	return endpoint.Id, nil
}

func FetchEndpointSecret(ctx context.Context, envToken, appID, endpointID string) (string, error) {
	client, err := svix.New(envToken, nil)
	if err != nil {
		return "", fmt.Errorf("create svix client: %w", err)
	}
	out, err := client.Endpoint.GetSecret(ctx, appID, endpointID)
	if err != nil {
		return "", fmt.Errorf("get svix endpoint %q secret: %w", endpointID, err)
	}
	return out.Key, nil
}

// ImportEventTypes fetches the OpenAPI spec at specURL and imports its event
// types into envToken's environment, archiving any event type not present in
// the spec (replaceAll), keeping the two in sync on every run. It returns how
// many event types the spec declares.
//
// This is the split SaaS catalogue policy: the vendor bootstrap and the
// legacy import command both reconcile against the spec the service serves.
// It is distinct from the Cloud tool's scoped upsert-only import.
func ImportEventTypes(ctx context.Context, envToken, specURL string) (int, error) {
	client, err := svix.New(envToken, nil)
	if err != nil {
		return 0, fmt.Errorf("create svix client: %w", err)
	}

	return importEventTypes(ctx, client, specURL)
}

func importEventTypes(ctx context.Context, client *svix.Svix, specURL string) (int, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, specURL, nil)
	if err != nil {
		return 0, fmt.Errorf("build request for OpenAPI spec %q: %w", specURL, err)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return 0, fmt.Errorf("fetch OpenAPI spec %q: %w", specURL, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return 0, fmt.Errorf("fetch OpenAPI spec %q: unexpected status %d", specURL, resp.StatusCode)
	}
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return 0, fmt.Errorf("read OpenAPI spec %q: %w", specURL, err)
	}

	declared, err := importCatalog(ctx, client, body)
	if err != nil {
		return 0, fmt.Errorf("import event types from %q: %w", specURL, err)
	}
	return declared, nil
}

// ValidateCatalogSpec checks the contract and the configured onboarding event
// filters before any provisioning writes.
func ValidateCatalogSpec(spec []byte, filters ...string) error {
	events, err := webhookTypes(spec)
	if err != nil {
		return err
	}
	for _, filter := range filters {
		if _, ok := events[filter]; !ok {
			return fmt.Errorf("onboarding event type %q is not declared", filter)
		}
	}
	return nil
}

// ImportCatalog imports a packaged OpenAPI contract into a newly created environment.
func ImportCatalog(ctx context.Context, envToken string, spec []byte) (int, error) {
	client, err := svix.New(envToken, nil)
	if err != nil {
		return 0, fmt.Errorf("create svix client: %w", err)
	}
	return importCatalog(ctx, client, spec)
}

func importCatalog(ctx context.Context, client *svix.Svix, body []byte) (int, error) {
	declared, err := declaredEventTypes(body)
	if err != nil {
		return 0, err
	}

	specRaw := string(body)
	replaceAll := true
	_, err = client.EventType.ImportOpenapi(ctx, models.EventTypeImportOpenApiIn{
		SpecRaw:    &specRaw,
		ReplaceAll: &replaceAll,
	}, nil)
	if err != nil {
		return 0, err
	}
	return declared, nil
}

// declaredEventTypes counts the event types a spec declares under `webhooks`,
// and refuses a spec that declares none.
//
// The import runs with replaceAll, so a spec without webhooks -- a proxy's
// error page served with a 200, a kaiten built without them -- would archive
// every event type in the environment, and every subscription create would
// then answer 422 until the next good run. Better to fail the Job.
func declaredEventTypes(spec []byte) (int, error) {
	events, err := webhookTypes(spec)
	return len(events), err
}

func webhookTypes(spec []byte) (map[string]json.RawMessage, error) {
	var doc struct {
		Webhooks map[string]json.RawMessage `json:"webhooks"`
	}
	if err := json.Unmarshal(spec, &doc); err != nil {
		return nil, fmt.Errorf("not a JSON OpenAPI document: %w", err)
	}
	if len(doc.Webhooks) == 0 {
		return nil, errors.New("declares no webhooks; refusing to import, which would archive every event type in the environment")
	}
	return doc.Webhooks, nil
}
