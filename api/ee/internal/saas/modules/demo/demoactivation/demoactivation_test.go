package demoactivation

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/kaitencloud/kaiten/api/pkg/fiberapi"
)

const baseLicense = "11111111-1111-4111-8111-111111111111"

// controlPlane keeps instances as the KbK does: a slug is given once.
type controlPlane struct {
	mu        sync.Mutex
	instances []sdk.Instance
	created   []sdk.InstanceInput
	lists     int
	down      error
	// beforeCreate runs just before a creation, out of the lock.
	beforeCreate func()
}

func (c *controlPlane) Get(_ context.Context, slug string) (sdk.Instance, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.down != nil {
		return sdk.Instance{}, c.down
	}
	for _, instance := range c.instances {
		if *instance.Slug == slug {
			return instance, nil
		}
	}
	return sdk.Instance{}, &sdk.Error{StatusCode: http.StatusNotFound}
}

func (c *controlPlane) List(context.Context) ([]sdk.Instance, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.lists++
	return append([]sdk.Instance(nil), c.instances...), c.down
}

func (c *controlPlane) Create(_ context.Context, in sdk.InstanceInput) (sdk.Instance, error) {
	if c.beforeCreate != nil {
		c.beforeCreate()
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	for _, instance := range c.instances {
		if *instance.Slug == *in.Slug {
			return sdk.Instance{}, &sdk.Error{StatusCode: http.StatusConflict, Code: "CreateInstance.SlugConflict"}
		}
	}
	instance := sdk.Instance{
		Id: new(uuid.NewString()), Slug: in.Slug, Name: in.Name, CustomerId: in.CustomerID, LicenseId: in.LicenseID,
		DeploymentZoneId: in.DeploymentZoneID, Metadata: &in.Metadata,
	}
	c.instances, c.created = append(c.instances, instance), append(c.created, in)
	return instance, nil
}

// onboard renames the placeholder as onboarding does.
func (c *controlPlane) onboard() {
	for i, instance := range c.instances {
		if *instance.Slug == placeholderSlug(instance.CustomerId) {
			c.instances[i].Slug = new(uuid.NewString())
		}
	}
}

// tryLock is advisory.Lock within one process.
type tryLock struct{ held sync.Map }

func (l *tryLock) Try(ctx context.Context, name string, step func(context.Context) error) (bool, error) {
	if _, taken := l.held.LoadOrStore(name, true); taken {
		return false, nil
	}
	defer l.held.Delete(name)
	return true, step(ctx)
}

func instanceOf(externalOrg, customer, zone string, metadata map[string]any) sdk.Instance {
	return sdk.Instance{
		Id: new("id-" + externalOrg), Slug: new(externalid.DeriveOrganizationID(externalOrg).String()), Name: "Acme",
		CustomerId: customer, LicenseId: uuid.NewString(), DeploymentZoneId: &zone, Metadata: &metadata,
	}
}

func call(t *testing.T, h *Handler, method string, caller principal.Principal) (int, string) {
	t.Helper()
	app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
	h.RegisterAPI(app.Group("/api", func(c fiber.Ctx) error {
		c.SetContext(principal.ContextWithPrincipal(t.Context(), &caller))
		return c.Next()
	}))
	response, err := app.Test(httptest.NewRequest(method, "/api"+Path, nil), fiber.TestConfig{Timeout: 10 * time.Second})
	require.NoError(t, err)
	defer func() { _ = response.Body.Close() }()
	var body json.RawMessage
	require.NoError(t, json.NewDecoder(response.Body).Decode(&body))
	return response.StatusCode, string(body)
}

var colleague = principal.Principal{ExternalOrganizationID: "org_acme", Subject: "user_colleague", Email: "colleague@acme.test"}

func TestActivation(t *testing.T) {
	own := instanceOf("org_acme", "customer-1", "zone-app", map[string]any{"owner": "owner@acme.test", "planBilling": true})
	other := instanceOf("org_other", "customer-2", "zone-app", map[string]any{"demo": true})
	plane := &controlPlane{instances: []sdk.Instance{own, other}}
	h := NewUseCase(plane, &tryLock{}, baseLicense)

	status, body := call(t, h, http.MethodGet, colleague)
	require.Equal(t, http.StatusOK, status)
	require.JSONEq(t, `{"state":"none"}`, body, "another customer's demo is not this one's")

	status, body = call(t, h, http.MethodPost, colleague)
	require.Equal(t, http.StatusAccepted, status, body)
	require.JSONEq(t, `{"state":"creating","name":"Acme Demo"}`, body)
	require.Len(t, plane.created, 1)
	created := plane.created[0]
	assert.Equal(t, "customer-1", created.CustomerID)
	assert.Equal(t, "zone-app", *created.DeploymentZoneID, "having a zone is what onboards it")
	assert.Equal(t, baseLicense, created.LicenseID)
	assert.Equal(t, map[string]any{
		"demo": true, "owner": "owner@acme.test", "demoRequestedBy": "colleague@acme.test", "demoActivatedFrom": "id-org_acme",
	}, created.Metadata)
	assert.Greater(t, created.EndLicenseDate.Sub(created.StartLicenseDate), 50*365*24*time.Hour, "it does not expire")

	lists := plane.lists
	for _, method := range []string{http.MethodGet, http.MethodPost} {
		_, body = call(t, h, method, colleague)
		require.JSONEq(t, `{"state":"creating","name":"Acme Demo"}`, body)
	}
	require.Equal(t, lists, plane.lists, "waiting for it lists nothing")

	plane.onboard()
	for _, method := range []string{http.MethodGet, http.MethodPost} {
		_, body = call(t, h, method, colleague)
		require.JSONEq(t, `{"state":"ready","name":"Acme Demo"}`, body)
	}
	require.Len(t, plane.created, 1)
}

func TestActivation_ADemoMadeByHandCounts(t *testing.T) {
	own := instanceOf("org_acme", "customer-1", "zone-app", nil)
	elsewhere := instanceOf("org_demo", "customer-1", "zone-demo", map[string]any{"demo": true})
	plane := &controlPlane{instances: []sdk.Instance{elsewhere, own}}
	h := NewUseCase(plane, &tryLock{}, baseLicense)
	_, body := call(t, h, http.MethodPost, colleague)
	require.JSONEq(t, `{"state":"ready","name":"Acme Demo","elsewhere":true}`, body)

	near := instanceOf("org_demo_near", "customer-1", "zone-app", map[string]any{"demo": true})
	near.Name = "Acme sandbox"
	plane.instances = append(plane.instances, near)
	_, body = call(t, h, http.MethodGet, colleague)
	require.JSONEq(t, `{"state":"ready","name":"Acme sandbox Demo"}`, body, "the one within reach comes first")
	require.Empty(t, plane.created)
}

func TestActivation_TwoClicksAtOnce(t *testing.T) {
	own := instanceOf("org_acme", "customer-1", "zone-app", nil)
	plane := &controlPlane{instances: []sdk.Instance{own}}
	h := NewUseCase(plane, &tryLock{}, baseLicense)
	plane.beforeCreate = func() {
		plane.beforeCreate = nil
		status, body := call(t, h, http.MethodPost, colleague)
		require.Equal(t, http.StatusAccepted, status)
		require.JSONEq(t, `{"state":"creating","name":"Acme Demo"}`, body)
	}
	status, body := call(t, h, http.MethodPost, colleague)
	require.Equal(t, http.StatusAccepted, status, body)
	require.Len(t, plane.created, 1)
}

// Two deployments share no lock: the customer's placeholder slug holds them apart.
func TestActivation_TwoDeploymentsAtOnce(t *testing.T) {
	plane := &controlPlane{instances: []sdk.Instance{
		instanceOf("org_acme", "customer-1", "zone-app", nil), instanceOf("org_acme_eu", "customer-1", "zone-eu", nil),
	}}
	h, elsewhere := NewUseCase(plane, &tryLock{}, baseLicense), NewUseCase(plane, &tryLock{}, baseLicense)
	plane.beforeCreate = func() {
		plane.beforeCreate = nil
		_, body := call(t, elsewhere, http.MethodPost, principal.Principal{ExternalOrganizationID: "org_acme_eu", Email: "eu@acme.test"})
		require.JSONEq(t, `{"state":"creating","name":"Acme Demo"}`, body)
	}
	status, body := call(t, h, http.MethodPost, colleague)
	require.Equal(t, http.StatusAccepted, status, body)
	require.JSONEq(t, `{"state":"creating","name":"Acme Demo","elsewhere":true}`, body)
	require.Len(t, plane.created, 1)
}

func TestActivation_Refusals(t *testing.T) {
	zoneless := instanceOf("org_zoneless", "customer-3", "", nil)
	zoneless.DeploymentZoneId = nil
	plane := &controlPlane{instances: []sdk.Instance{
		instanceOf("org_acme", "customer-1", "zone-app", nil),
		instanceOf("org_demo", "customer-2", "zone-app", map[string]any{"demo": true}), zoneless,
	}}
	h := NewUseCase(plane, &tryLock{}, baseLicense)
	for _, tc := range []struct {
		caller   principal.Principal
		wantHTTP int
		wantCode string
		wantGet  string
	}{
		{principal.Principal{ExternalOrganizationID: "org_acme", Subject: "ksa_robot"}, 403, "DemoActivation.PersonRequired", `{"state":"none"}`},
		{principal.Principal{ExternalOrganizationID: "org_demo", Email: "a@b.test"}, 403, "DemoActivation.IsDemo", `{"state":"unavailable"}`},
		{principal.Principal{ExternalOrganizationID: "org_unknown", Email: "a@b.test"}, 404, "DemoActivation.NotProvisioned", `{"state":"unavailable"}`},
		{principal.Principal{ExternalOrganizationID: "org_zoneless", Email: "a@b.test"}, 404, "DemoActivation.NotProvisioned", `{"state":"unavailable"}`},
	} {
		status, body := call(t, h, http.MethodPost, tc.caller)
		require.Equal(t, tc.wantHTTP, status, body)
		require.Contains(t, body, `"`+tc.wantCode+`"`)
		_, body = call(t, h, http.MethodGet, tc.caller)
		require.JSONEq(t, tc.wantGet, body)
	}

	// The control plane's own answers are not the caller's: a 403 of its included.
	for _, down := range []error{errors.New("no route to host"), &sdk.Error{StatusCode: http.StatusForbidden}} {
		plane.down = down
		for _, method := range []string{http.MethodGet, http.MethodPost} {
			status, body := call(t, h, method, colleague)
			require.Equal(t, http.StatusServiceUnavailable, status, body)
			require.Contains(t, body, `"DemoActivation.Unavailable"`)
		}
	}
	require.Empty(t, plane.created)
}
