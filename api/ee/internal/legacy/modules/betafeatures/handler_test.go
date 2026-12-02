package betafeatures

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

	"github.com/gofiber/fiber/v3"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/kaitencloud/kaiten/api/pkg/fiberapi"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
)

const testClerkOrgID = "org_2acmeXYZ"

type fakeKbK struct {
	stages   map[string]string // flag slug -> stage; a slug absent is no flag
	lists    betaLists
	noInst   bool
	flagErr  error
	listErr  error
	writeErr error

	gotInstance string
	writes      []betaLists
}

func (f *fakeKbK) flagStage(_ context.Context, slug string) (string, error) {
	if f.flagErr != nil {
		return "", f.flagErr
	}
	stage, ok := f.stages[slug]
	if !ok {
		return "", errNotFound
	}

	return stage, nil
}

func (f *fakeKbK) betaLists(_ context.Context, slug string) (betaLists, error) {
	f.gotInstance = slug
	if f.noInst {
		return betaLists{}, errNotFound
	}

	return f.lists, f.listErr
}

func (f *fakeKbK) writeBetaLists(_ context.Context, slug string, lists betaLists) error {
	f.gotInstance = slug
	f.writes = append(f.writes, lists)

	return f.writeErr
}

var betas = map[string]string{
	"new-editor":   "public_beta",
	"dark-mode":    "open_beta",
	"ai-credits":   "private_beta",
	"plan-billing": "",
}

var toggler = []string{"write:beta_features"}

// serve mounts the route as the server does, behind a principal holding scopes
// in the Clerk organization testClerkOrgID.
func serve(t *testing.T, h *Handler, scopes []string, flagSlug, body string) *http.Response {
	t.Helper()
	app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
	api := app.Group("/api", func(c fiber.Ctx) error {
		c.SetContext(principal.ContextWithPrincipal(c.Context(), &principal.Principal{
			Token: "jwt", Subject: "user_1", ExternalOrganizationID: testClerkOrgID, Scopes: scopes,
		}))
		return c.Next()
	})
	h.RegisterAPI(api)

	req := httptest.NewRequestWithContext(t.Context(), http.MethodPut, "/api/beta-features/"+flagSlug, strings.NewReader(body))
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

func feature(t *testing.T, resp *http.Response) Feature {
	t.Helper()
	var got Feature
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&got))

	return got
}

func TestTheScopeIsRequired(t *testing.T) {
	for name, scopes := range map[string][]string{
		"no scope":          nil,
		"read only":         {"read:beta_features", "read:*"},
		"every other write": {"write:instances", "write:feature_flags", "write:organizations", "write:webhooks"},
	} {
		t.Run(name, func(t *testing.T) {
			kbk := &fakeKbK{stages: betas}

			resp := serve(t, &Handler{kbk: kbk}, scopes, "new-editor", `{"enabled":true}`)

			require.Equal(t, http.StatusForbidden, resp.StatusCode)
			assert.Equal(t, "RequireScope.MissingScope", problemCode(t, resp))
			assert.Empty(t, kbk.writes)
		})
	}
}

func TestAnAdministratorHoldsTheScope(t *testing.T) {
	kbk := &fakeKbK{stages: betas}

	resp := serve(t, &Handler{kbk: kbk}, []string{"write:*"}, "new-editor", `{"enabled":true}`)

	require.Equal(t, http.StatusOK, resp.StatusCode)
	assert.Len(t, kbk.writes, 1)
}

// The stage is the trust boundary: an unknown flag, a flag with no stage and a
// private beta get the same refusal, and nothing is read or written for them.
func TestOnlyAPublicOrOpenBetaIsToggled(t *testing.T) {
	for name, slug := range map[string]string{
		"an unknown flag":      "no-such-flag",
		"a flag with no stage": "plan-billing",
		"a private beta":       "ai-credits",
		"an unknown stage":     "odd",
	} {
		t.Run(name, func(t *testing.T) {
			kbk := &fakeKbK{stages: map[string]string{
				"ai-credits": "private_beta", "plan-billing": "", "odd": "general_availability",
			}}

			resp := serve(t, &Handler{kbk: kbk}, toggler, slug, `{"enabled":true}`)

			require.Equal(t, http.StatusForbidden, resp.StatusCode)
			assert.Equal(t, "SetBetaFeature.NotToggleable", problemCode(t, resp))
			assert.Empty(t, kbk.gotInstance, "the instance is not even read")
			assert.Empty(t, kbk.writes)
		})
	}
}

func TestTurningABetaOnOptsIn(t *testing.T) {
	kbk := &fakeKbK{stages: betas, lists: betaLists{optIn: []string{"dark-mode"}}}

	resp := serve(t, &Handler{kbk: kbk}, toggler, "new-editor", `{"enabled":true}`)

	require.Equal(t, http.StatusOK, resp.StatusCode)
	assert.Equal(t, Feature{FlagSlug: "new-editor", Enabled: true}, feature(t, resp))
	require.Len(t, kbk.writes, 1)
	assert.Equal(t, betaLists{optIn: []string{"dark-mode", "new-editor"}, optOut: []string{}}, kbk.writes[0])
	assert.Equal(t, externalid.DeriveOrganizationID(testClerkOrgID).String(), kbk.gotInstance,
		"the organization's KbK instance is the one its id names")
}

func TestTurningABetaOffOptsOut(t *testing.T) {
	kbk := &fakeKbK{stages: betas, lists: betaLists{optOut: []string{"new-editor"}}}

	resp := serve(t, &Handler{kbk: kbk}, toggler, "dark-mode", `{"enabled":false}`)

	require.Equal(t, http.StatusOK, resp.StatusCode)
	assert.Equal(t, Feature{FlagSlug: "dark-mode", Enabled: false}, feature(t, resp))
	require.Len(t, kbk.writes, 1)
	assert.Equal(t, betaLists{optIn: []string{}, optOut: []string{"new-editor", "dark-mode"}}, kbk.writes[0])
}

func TestTheSlugLeavesTheOtherList(t *testing.T) {
	for name, tc := range map[string]struct {
		enabled bool
		lists   betaLists
		want    betaLists
	}{
		"on, from opted out": {
			enabled: true,
			lists:   betaLists{optIn: []string{"dark-mode"}, optOut: []string{"x", "new-editor"}},
			want:    betaLists{optIn: []string{"dark-mode", "new-editor"}, optOut: []string{"x"}},
		},
		"off, from opted in": {
			enabled: false,
			lists:   betaLists{optIn: []string{"new-editor", "dark-mode"}, optOut: []string{"x"}},
			want:    betaLists{optIn: []string{"dark-mode"}, optOut: []string{"x", "new-editor"}},
		},
		"on, from both lists at once": {
			enabled: true,
			lists:   betaLists{optIn: []string{"new-editor"}, optOut: []string{"new-editor"}},
			want:    betaLists{optIn: []string{"new-editor"}, optOut: []string{}},
		},
		"on, duplicates dropped": {
			enabled: true,
			lists:   betaLists{optIn: []string{"dark-mode", "dark-mode"}, optOut: []string{"new-editor", "new-editor"}},
			want:    betaLists{optIn: []string{"dark-mode", "new-editor"}, optOut: []string{}},
		},
	} {
		t.Run(name, func(t *testing.T) {
			body := `{"enabled":false}`
			if tc.enabled {
				body = `{"enabled":true}`
			}
			kbk := &fakeKbK{stages: betas, lists: tc.lists}

			resp := serve(t, &Handler{kbk: kbk}, toggler, "new-editor", body)

			require.Equal(t, http.StatusOK, resp.StatusCode)
			require.Len(t, kbk.writes, 1, "both lists in one write")
			assert.Equal(t, tc.want, kbk.writes[0])
		})
	}
}

func TestTheStateAlreadyHeldWritesNothing(t *testing.T) {
	for name, tc := range map[string]struct {
		body  string
		lists betaLists
	}{
		"on":  {`{"enabled":true}`, betaLists{optIn: []string{"new-editor"}, optOut: []string{"dark-mode"}}},
		"off": {`{"enabled":false}`, betaLists{optIn: []string{"dark-mode"}, optOut: []string{"new-editor"}}},
	} {
		t.Run(name, func(t *testing.T) {
			kbk := &fakeKbK{stages: betas, lists: tc.lists}

			resp := serve(t, &Handler{kbk: kbk}, toggler, "new-editor", tc.body)

			require.Equal(t, http.StatusOK, resp.StatusCode)
			assert.Empty(t, kbk.writes)
		})
	}
}

func TestAbsentListsAreEmpty(t *testing.T) {
	for name, tc := range map[string]struct {
		body string
		want betaLists
	}{
		"on":  {`{"enabled":true}`, betaLists{optIn: []string{"new-editor"}, optOut: []string{}}},
		"off": {`{"enabled":false}`, betaLists{optIn: []string{}, optOut: []string{"new-editor"}}},
	} {
		t.Run(name, func(t *testing.T) {
			kbk := &fakeKbK{stages: betas}

			resp := serve(t, &Handler{kbk: kbk}, toggler, "new-editor", tc.body)

			require.Equal(t, http.StatusOK, resp.StatusCode)
			require.Len(t, kbk.writes, 1)
			assert.Equal(t, tc.want, kbk.writes[0])
		})
	}
}

func TestTheBodyNamesTheState(t *testing.T) {
	for name, body := range map[string]string{
		"empty object": `{}`,
		"not json":     `enabled`,
		"not a bool":   `{"enabled":"yes"}`,
	} {
		t.Run(name, func(t *testing.T) {
			kbk := &fakeKbK{stages: betas}

			resp := serve(t, &Handler{kbk: kbk}, toggler, "new-editor", body)

			require.Equal(t, http.StatusBadRequest, resp.StatusCode)
			assert.Equal(t, "SetBetaFeature.InvalidBody", problemCode(t, resp))
			assert.Empty(t, kbk.writes)
		})
	}
}

func TestAnOrganizationWithoutAKbKInstanceIsNotProvisioned(t *testing.T) {
	resp := serve(t, &Handler{kbk: &fakeKbK{stages: betas, noInst: true}}, toggler, "new-editor", `{"enabled":true}`)

	require.Equal(t, http.StatusNotFound, resp.StatusCode)
	assert.Equal(t, "SetBetaFeature.NotProvisioned", problemCode(t, resp))
}

func TestAListKbKRefusesIsAConflict(t *testing.T) {
	kbk := &fakeKbK{stages: betas, writeErr: errRefused}

	resp := serve(t, &Handler{kbk: kbk}, toggler, "new-editor", `{"enabled":true}`)

	require.Equal(t, http.StatusConflict, resp.StatusCode)
	assert.Equal(t, "SetBetaFeature.NotAccepted", problemCode(t, resp))
}

func TestKbKFailingIsUnavailable(t *testing.T) {
	for name, kbk := range map[string]*fakeKbK{
		"the flag read":      {flagErr: errors.New("connection refused")},
		"the instance read":  {stages: betas, listErr: errors.New("connection refused")},
		"the metadata write": {stages: betas, writeErr: errors.New("kbk answered 403 Auth.MissingScope")},
	} {
		t.Run(name, func(t *testing.T) {
			resp := serve(t, &Handler{kbk: kbk}, toggler, "new-editor", `{"enabled":true}`)

			require.Equal(t, http.StatusServiceUnavailable, resp.StatusCode, "nothing was decided: retry")
			assert.Equal(t, "SetBetaFeature.Unavailable", problemCode(t, resp))
		})
	}
}

// The client talks to KbK through sdk-go as the route needs: the flag read, the
// instance read, then one PATCH carrying both lists, with the dogfooding
// credential re-read from its file.
func TestTheKbKClientReadsAndPatches(t *testing.T) {
	var gotAuth []string
	var patched map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = append(gotAuth, r.Header.Get("Authorization"))
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/api/feature-flags/new-editor":
			_, _ = io.WriteString(w, `{"name":"New editor","slug":"new-editor","type":"BOOLEAN","enabled":true,"eventName":"e",`+
				`"defaultVariant":"off","metadata":{"fallback_value":false,"stage":"public_beta"}}`)
		case r.Method == http.MethodGet && r.URL.Path == "/api/feature-flags/plain":
			_, _ = io.WriteString(w, `{"name":"Plain","slug":"plain","type":"BOOLEAN","enabled":true,"eventName":"e",`+
				`"defaultVariant":"off","metadata":{"fallback_value":false}}`)
		case r.Method == http.MethodGet && r.URL.Path == "/api/instances/org-slug":
			_, _ = io.WriteString(w, `{"slug":"org-slug","customerSlug":"acme","metadata":{"betaAccess":["ai-credits"],"betaOptOut":["new-editor"]}}`)
		case r.Method == http.MethodGet && r.URL.Path == "/api/instances/odd":
			_, _ = io.WriteString(w, `{"slug":"odd","metadata":{"betaOptIn":"new-editor"}}`)
		case r.Method == http.MethodGet:
			w.Header().Set("Content-Type", "application/problem+json")
			w.WriteHeader(http.StatusNotFound)
			_, _ = io.WriteString(w, `{"title":"Not Found","status":404,"code":"GetFeatureFlag.NotFound"}`)
		case r.Method == http.MethodPatch && r.URL.Path == "/api/instances/org-slug":
			require.NoError(t, json.NewDecoder(r.Body).Decode(&patched))
			w.WriteHeader(http.StatusNoContent)
		case r.Method == http.MethodPatch && r.URL.Path == "/api/instances/refused":
			w.Header().Set("Content-Type", "application/problem+json")
			w.WriteHeader(http.StatusUnprocessableEntity)
			_, _ = io.WriteString(w, `{"title":"Unprocessable Entity","status":422,"code":"MetadataValidation.Failed"}`)
		default:
			w.WriteHeader(http.StatusTeapot)
		}
	}))
	t.Cleanup(server.Close)
	tokenFile := filepath.Join(t.TempDir(), "token")
	require.NoError(t, os.WriteFile(tokenFile, []byte("ksh_dogfooding\n"), 0o600))
	client := &kbkClient{apiURL: server.URL + "/api", tokenFile: tokenFile, http: server.Client()}

	stage, err := client.flagStage(t.Context(), "new-editor")
	require.NoError(t, err)
	assert.Equal(t, "public_beta", stage)
	stage, err = client.flagStage(t.Context(), "plain")
	require.NoError(t, err)
	assert.Empty(t, stage)
	_, err = client.flagStage(t.Context(), "nobody")
	require.ErrorIs(t, err, errNotFound)

	lists, err := client.betaLists(t.Context(), "org-slug")
	require.NoError(t, err)
	assert.Equal(t, betaLists{optOut: []string{"new-editor"}}, lists, "betaOptIn absent is empty")
	_, err = client.betaLists(t.Context(), "nobody")
	require.ErrorIs(t, err, errNotFound)
	_, err = client.betaLists(t.Context(), "odd")
	require.Error(t, err, "a list that is not a list is not read as one")

	require.NoError(t, client.writeBetaLists(t.Context(), "org-slug", betaLists{optIn: []string{"new-editor"}}))
	assert.Equal(t, map[string]any{"metadata": map[string]any{
		"betaOptIn": []any{"new-editor"}, "betaOptOut": []any{},
	}}, patched, "both lists in one merge, an empty one sent as [] and betaAccess untouched")
	require.ErrorIs(t, client.writeBetaLists(t.Context(), "refused", betaLists{}), errRefused)

	for _, header := range gotAuth {
		assert.Equal(t, "Bearer ksh_dogfooding", header)
	}
}
