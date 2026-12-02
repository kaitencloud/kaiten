package subscriptions

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gofiber/fiber/v3"
	fiberapi "github.com/kaitencloud/kaiten/api/pkg/fiberapi"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
)

// licence answers every check the same way, and records what it was asked.
type licence struct {
	entitled bool
	err      error

	asked []string
}

func (l *licence) Entitled(_ context.Context, externalOrganizationID, entitlementSlug string) (bool, error) {
	l.asked = append(l.asked, externalOrganizationID+" "+entitlementSlug)
	return l.entitled, l.err
}

// app serves the module under /api, as the server does, behind a stand-in for the
// auth middleware that authenticates every request as org_acme with both webhooks
// scopes. A sibling module's route sits beside it, on the same group.
//
// The Svix client is nil: a request the licence check lets through and that reaches
// a handler fails there, which is how the tests below see it was let through.
func app(t *testing.T, entitlements Entitlements) *fiber.App {
	t.Helper()

	server := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
	api := server.Group("/api")
	api.Use(func(c fiber.Ctx) error {
		c.SetContext(principal.ContextWithPrincipal(c.Context(), &principal.Principal{
			ExternalOrganizationID: "org_acme",
			Scopes:                 []string{"read:webhooks", "write:webhooks"},
		}))
		return c.Next()
	})

	NewUseCases(nil, entitlements).RegisterAPI(api)
	api.Get("/demo/status", func(c fiber.Ctx) error { return c.SendStatus(http.StatusOK) })

	return server
}

// Every route the module serves, the history and the delivery routes included.
var routes = []struct{ method, path string }{
	{http.MethodGet, "/api/webhooks"},
	{http.MethodPost, "/api/webhooks"},
	{http.MethodGet, "/api/webhooks/history"},
	{http.MethodGet, "/api/webhooks/ep-1"},
	{http.MethodPut, "/api/webhooks/ep-1"},
	{http.MethodDelete, "/api/webhooks/ep-1"},
	{http.MethodGet, "/api/webhooks/ep-1/messages"},
	{http.MethodGet, "/api/webhooks/ep-1/messages/msg_1"},
	{http.MethodPost, "/api/webhooks/ep-1/messages/msg_1/resend"},
}

type problem struct {
	Status int    `json:"status"`
	Code   string `json:"code"`
}

func call(t *testing.T, server *fiber.App, method, path string) (int, problem) {
	t.Helper()

	response, err := server.Test(httptest.NewRequest(method, path, nil))
	require.NoError(t, err)
	t.Cleanup(func() { _ = response.Body.Close() })

	var body problem
	_ = json.NewDecoder(response.Body).Decode(&body)

	return response.StatusCode, body
}

func TestEveryRouteIsRefusedToAnOrganizationWhoseLicenceLacksWebhooks(t *testing.T) {
	t.Parallel()

	entitlements := &licence{entitled: false}
	server := app(t, entitlements)

	for _, route := range routes {
		status, body := call(t, server, route.method, route.path)

		assert.Equal(t, http.StatusForbidden, status, "%s %s", route.method, route.path)
		assert.Equal(t, "Webhooks.NotEntitled", body.Code, "%s %s", route.method, route.path)
	}

	require.NotEmpty(t, entitlements.asked)
	assert.Equal(t, "org_acme "+EntitlementSlug, entitlements.asked[0])
}

// A licence that could not be read is not a licence that says no.
func TestEveryRouteIsUnavailableWhileTheLicenceCannotBeRead(t *testing.T) {
	t.Parallel()

	server := app(t, &licence{err: errors.New("kbk unreachable")})

	for _, route := range routes {
		status, body := call(t, server, route.method, route.path)

		assert.Equal(t, http.StatusServiceUnavailable, status, "%s %s", route.method, route.path)
		assert.Equal(t, "Webhooks.EntitlementVerificationUnavailable", body.Code, "%s %s", route.method, route.path)
	}
}

func TestAnEntitledOrganizationReachesTheHandlers(t *testing.T) {
	t.Parallel()

	gate := requireEntitlement(&licence{entitled: true})
	server := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
	server.Use(func(c fiber.Ctx) error {
		c.SetContext(principal.ContextWithPrincipal(c.Context(), &principal.Principal{ExternalOrganizationID: "org_acme"}))
		return c.Next()
	})
	server.Use("/webhooks", gate)
	server.Get("/webhooks", func(c fiber.Ctx) error { return c.SendStatus(http.StatusOK) })

	status, _ := call(t, server, http.MethodGet, "/webhooks")

	assert.Equal(t, http.StatusOK, status)
}

// The check is the module's, mounted on the group it shares with other modules: it
// must not reach theirs.
func TestTheLicenceCheckStopsAtTheModulesOwnRoutes(t *testing.T) {
	t.Parallel()

	entitlements := &licence{entitled: false}
	server := app(t, entitlements)

	status, _ := call(t, server, http.MethodGet, "/api/demo/status")

	assert.Equal(t, http.StatusOK, status)
	assert.Empty(t, entitlements.asked)
}

func TestARequestWithNoCallerIsRefusedBeforeTheLicenceIsRead(t *testing.T) {
	t.Parallel()

	entitlements := &licence{entitled: true}
	server := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
	server.Use("/webhooks", requireEntitlement(entitlements))
	server.Get("/webhooks", func(c fiber.Ctx) error { return c.SendStatus(http.StatusOK) })

	status, _ := call(t, server, http.MethodGet, "/webhooks")

	assert.Equal(t, http.StatusUnauthorized, status)
	assert.Empty(t, entitlements.asked)
}
