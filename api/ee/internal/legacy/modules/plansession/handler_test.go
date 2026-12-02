package plansession

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/kaitencloud/kaiten/api/pkg/fiberapi"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
)

const testClerkOrgID = "org_2acmeXYZ"

type fakeFlags struct {
	on  bool
	got uuid.UUID
}

func (f *fakeFlags) IsPlanBilling(_ context.Context, org uuid.UUID) bool {
	f.got = org
	return f.on
}

type fakeKbK struct {
	customer    string
	instanceErr error
	sessionErr  error

	gotInstance string
	gotCustomer string
	gotTTL      time.Duration
	minted      int
}

func (f *fakeKbK) instanceCustomer(_ context.Context, slug string) (string, error) {
	f.gotInstance = slug
	return f.customer, f.instanceErr
}

func (f *fakeKbK) createSession(_ context.Context, customer, instance string, ttl time.Duration) (Session, error) {
	f.minted++
	f.gotCustomer, f.gotInstance, f.gotTTL = customer, instance, ttl
	if f.sessionErr != nil {
		return Session{}, f.sessionErr
	}

	return Session{Token: "kst_test", ExpiresAt: time.Date(2027, 1, 1, 12, 30, 0, 0, time.UTC)}, nil
}

// serve mounts the route as the server does, behind a principal holding scopes
// in the Clerk organization testClerkOrgID.
func serve(t *testing.T, h *Handler, scopes []string, body string) *http.Response {
	t.Helper()
	app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
	api := app.Group("/api", func(c fiber.Ctx) error {
		c.SetContext(principal.ContextWithPrincipal(c.Context(), &principal.Principal{
			Token: "jwt", Subject: "user_1", ExternalOrganizationID: testClerkOrgID, Scopes: scopes,
		}))
		return c.Next()
	})
	h.RegisterAPI(api)

	req := httptest.NewRequestWithContext(t.Context(), http.MethodPost, "/api"+SessionPath, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	resp, err := app.Test(req)
	require.NoError(t, err)
	t.Cleanup(func() { _ = resp.Body.Close() })

	return resp
}

func problemCode(t *testing.T, resp *http.Response) string {
	t.Helper()
	var problem struct {
		Code string `json:"code"`
	}
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&problem))

	return problem.Code
}

var admin = []string{"write:*"}

func TestAnAdministratorGetsASessionForTheirOwnOrganization(t *testing.T) {
	flags, kbk := &fakeFlags{on: true}, &fakeKbK{customer: "acme"}
	// The body names another organization: nothing in a request chooses it.
	resp := serve(t, &Handler{flags: flags, kbk: kbk}, admin, `{"organizationId":"`+uuid.NewString()+`","instanceSlug":"someone-else"}`)

	require.Equal(t, http.StatusCreated, resp.StatusCode)
	assert.Equal(t, "no-store", resp.Header.Get("Cache-Control"), "a bearer token is cached nowhere")
	var session Session
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&session))
	assert.Equal(t, "kst_test", session.Token)
	assert.False(t, session.ExpiresAt.IsZero())

	own := externalid.DeriveOrganizationID(testClerkOrgID)
	assert.Equal(t, own, flags.got, "the flag is read for the caller's organization")
	assert.Equal(t, own.String(), kbk.gotInstance, "the organization's KbK instance is the one its id names (§18.1)")
	assert.Equal(t, "acme", kbk.gotCustomer, "and the session acts for that instance's customer")
	assert.Equal(t, 30*time.Minute, kbk.gotTTL)
}

func TestOnlyAnAdministratorGetsOne(t *testing.T) {
	kbk := &fakeKbK{customer: "acme"}
	editor := []string{"write:instances", "write:customers", "write:licenses", "write:organizations"}

	resp := serve(t, &Handler{flags: &fakeFlags{on: true}, kbk: kbk}, editor, `{}`)

	require.Equal(t, http.StatusForbidden, resp.StatusCode, "every write:<module> is not the administrator role")
	assert.Equal(t, 0, kbk.minted)
}

func TestNoSessionWhereThePlanBillingFlagIsOff(t *testing.T) {
	kbk := &fakeKbK{customer: "acme"}

	resp := serve(t, &Handler{flags: &fakeFlags{on: false}, kbk: kbk}, admin, `{}`)

	require.Equal(t, http.StatusForbidden, resp.StatusCode)
	assert.Equal(t, "CreatePlanSession.NotEnabled", problemCode(t, resp))
	assert.Equal(t, 0, kbk.minted)
}

func TestAnOrganizationWithoutAKbKInstanceIsNotProvisioned(t *testing.T) {
	resp := serve(t, &Handler{flags: &fakeFlags{on: true}, kbk: &fakeKbK{instanceErr: errNotFound}}, admin, `{}`)

	require.Equal(t, http.StatusNotFound, resp.StatusCode)
	assert.Equal(t, "CreatePlanSession.NotProvisioned", problemCode(t, resp))
}

func TestKbKFailingIsUnavailable(t *testing.T) {
	for name, kbk := range map[string]*fakeKbK{
		"the instance read": {instanceErr: errors.New("connection refused")},
		"the session mint":  {customer: "acme", sessionErr: errors.New("kbk answered 403 Auth.MissingScope")},
	} {
		t.Run(name, func(t *testing.T) {
			resp := serve(t, &Handler{flags: &fakeFlags{on: true}, kbk: kbk}, admin, `{}`)

			require.Equal(t, http.StatusServiceUnavailable, resp.StatusCode, "nothing was decided: retry")
			assert.Equal(t, "CreatePlanSession.Unavailable", problemCode(t, resp))
		})
	}
}

// The client talks to KbK through sdk-go as the route needs: the instance read,
// then the session, with the dogfooding credential re-read from its file.
func TestTheKbKClientReadsTheInstanceAndMintsTheSession(t *testing.T) {
	var gotAuth []string
	var minted map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = append(gotAuth, r.Header.Get("Authorization"))
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/api/instances/org-slug":
			_, _ = io.WriteString(w, `{"slug":"org-slug","customerSlug":"acme"}`)
		case r.Method == http.MethodGet:
			// As kaiten answers a missing instance: a problem document.
			w.Header().Set("Content-Type", "application/problem+json")
			w.WriteHeader(http.StatusNotFound)
			_, _ = io.WriteString(w, `{"title":"Not Found","status":404,"code":"GetInstance.NotFound"}`)
		case r.Method == http.MethodPost && r.URL.Path == "/api/customer-sessions":
			require.NoError(t, json.NewDecoder(r.Body).Decode(&minted))
			w.WriteHeader(http.StatusCreated)
			_, _ = io.WriteString(w, `{"id":"s1","token":"kst_abc","expiresAt":"2027-01-01T12:30:00Z","customerSlug":"acme"}`)
		default:
			w.WriteHeader(http.StatusTeapot)
		}
	}))
	t.Cleanup(server.Close)
	tokenFile := filepath.Join(t.TempDir(), "token")
	require.NoError(t, os.WriteFile(tokenFile, []byte("ksh_dogfooding\n"), 0o600))
	client := &kbkClient{apiURL: server.URL + "/api", tokenFile: tokenFile, http: server.Client()}

	customer, err := client.instanceCustomer(t.Context(), "org-slug")
	require.NoError(t, err)
	assert.Equal(t, "acme", customer)
	_, err = client.instanceCustomer(t.Context(), "nobody")
	require.ErrorIs(t, err, errNotFound)

	session, err := client.createSession(t.Context(), "acme", "org-slug", 30*time.Minute)
	require.NoError(t, err)
	assert.Equal(t, "kst_abc", session.Token)
	assert.Equal(t, map[string]any{"customerSlug": "acme", "instanceSlug": "org-slug", "ttlSeconds": float64(1800)}, minted)
	for _, header := range gotAuth {
		assert.Equal(t, "Bearer ksh_dogfooding", header)
	}
}
