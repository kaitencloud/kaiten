package stripeapp

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/fiberapi"
)

// routes is the two operations on a Fiber app answering problems as Core
// does, behind a stand-in for Core's authentication.
func routes(t *testing.T, f *connectFixture, authenticated bool) *fiber.App {
	t.Helper()
	app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
	api := app.Group("/api", func(c fiber.Ctx) error {
		if authenticated {
			c.SetContext(principal.ContextWithPrincipal(c.Context(), &principal.Principal{
				Kind: principal.KindOrganization, UserID: f.cl.UserID(), OrganizationID: f.cl.OrganizationID(), Scopes: f.cl.Scopes(),
			}))
		}
		return c.Next()
	})
	f.connector.Register(api)
	return app
}

func post(t *testing.T, app *fiber.App, path, body string) (int, map[string]any) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	resp, err := app.Test(req)
	require.NoError(t, err)
	defer func() { _ = resp.Body.Close() }()
	raw, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	var out map[string]any
	require.NoError(t, json.Unmarshal(raw, &out), string(raw))
	return resp.StatusCode, out
}

const base = "/api/connectors/kaiten.integration.billing.stripe/oauth"

func TestRoutesConnectThroughHTTP(t *testing.T) {
	f := newConnectFixture(t)
	app := routes(t, f, true)

	status, authorization := post(t, app, base+"/authorization", `{"livemode": false}`)
	require.Equal(t, http.StatusCreated, status)
	link := authorization["authorizeUrl"].(string)
	state := link[strings.Index(link, "state=")+len("state="):]

	status, connected := post(t, app, base+"/exchange", `{"code": "ac_1", "state": "`+state+`"}`)
	require.Equal(t, http.StatusOK, status, connected)
	require.Equal(t, true, connected["activated"])
}

func TestRoutesRefuse(t *testing.T) {
	for name, tc := range map[string]struct {
		path, body    string
		authenticated bool
		status        int
		code          string
	}{
		"no livemode":             {"/authorization", `{}`, true, 400, "CreateConnectorAuthorization.InvalidPayload"},
		"an unknown member":       {"/authorization", `{"livemode": false, "mode": "test"}`, true, 400, "CreateConnectorAuthorization.InvalidPayload"},
		"not JSON":                {"/authorization", `livemode`, true, 400, "CreateConnectorAuthorization.InvalidPayload"},
		"no code":                 {"/exchange", `{"state": "s"}`, true, 400, "ExchangeConnectorAuthorization.InvalidPayload"},
		"a code far too long":     {"/exchange", `{"code": "` + strings.Repeat("a", maxField+1) + `", "state": "s"}`, true, 400, "ExchangeConnectorAuthorization.InvalidPayload"},
		"an unknown state":        {"/exchange", `{"code": "ac_1", "state": "s"}`, true, 422, "ExchangeConnectorAuthorization.StateInvalid"},
		"no authenticated caller": {"/authorization", `{"livemode": false}`, false, 401, ""},
	} {
		t.Run(name, func(t *testing.T) {
			f := newConnectFixture(t)
			status, problem := post(t, routes(t, f, tc.authenticated), base+tc.path, tc.body)
			if tc.code != "" {
				require.Equal(t, tc.code, problem["code"])
			}
			require.Equal(t, tc.status, status, problem)
			require.Empty(t, f.connections.states, "nothing is written on a refusal")
		})
	}
}
