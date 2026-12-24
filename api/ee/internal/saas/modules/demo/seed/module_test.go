package seed_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/rundb"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/rundb/rundbtest"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/demolicense"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/seed"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/fiberapi"
)

const (
	neverSeeded = `{"is_demo":true,"seeded":false,"seeding":false,"resettable":false}`
	seeded      = `{"is_demo":true,"seeded":true,"seeding":false,"resettable":true}`
)

type sandbox bool

func (s sandbox) IsDemo(context.Context, uuid.UUID) bool { return bool(s) }

// module is the demo module's three routes over a fake organization, called by
// someone who holds scopes.
type module struct {
	t      *testing.T
	org    *seed.FakeOrganization
	table  *rundbtest.Memory
	flag   sandbox
	scopes []string

	core    seed.Core
	license *demolicense.Keeper
}

func newModule(t *testing.T) *module {
	org, core := seed.NewFakeOrganization(t)
	return &module{t: t, org: org, core: core, table: rundbtest.New(), flag: true, scopes: []string{"write:*"}}
}

// call answers the status and the body, once the run it started has ended.
func (m *module) call(method, path string) (int, string) {
	m.t.Helper()
	routes := demo.NewUseCases(m.core, m.flag, rundb.New(m.table, rundb.DefaultLeaseTTL), m.license)
	app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
	api := app.Group("/api", func(c fiber.Ctx) error {
		c.SetContext(principal.ContextWithPrincipal(m.t.Context(), &principal.Principal{
			Token: "caller-token", ExternalOrganizationID: "org_demo", Subject: "user_demo", Scopes: m.scopes,
		}))
		return c.Next()
	})
	routes.RegisterAPI(api)

	response, err := app.Test(httptest.NewRequest(method, "/api/demo/"+path, nil), fiber.TestConfig{Timeout: time.Minute})
	require.NoError(m.t, err)
	defer func() { _ = response.Body.Close() }()
	require.NoError(m.t, routes.Shutdown(m.t.Context()))

	var body json.RawMessage
	require.NoError(m.t, json.NewDecoder(response.Body).Decode(&body))
	return response.StatusCode, string(body)
}

func (m *module) start(path string) {
	m.t.Helper()
	status, body := m.call(http.MethodPost, path)
	require.Equal(m.t, http.StatusAccepted, status, body)
}

func (m *module) refused(path string, wantStatus int, wantCode string) {
	m.t.Helper()
	status, body := m.call(http.MethodPost, path)
	require.Equal(m.t, wantStatus, status, body)
	var problem struct{ Code string }
	require.NoError(m.t, json.Unmarshal([]byte(body), &problem))
	require.Equal(m.t, wantCode, problem.Code)
}

func (m *module) requireStatus(want string) {
	m.t.Helper()
	status, body := m.call(http.MethodGet, "status")
	require.Equal(m.t, http.StatusOK, status, body)
	require.JSONEq(m.t, want, body)
}

func failed(operation, reason, resettable string) string {
	return `{"is_demo":true,"seeded":false,"seeding":false,"resettable":` + resettable +
		`,"failure":{"operation":"` + operation + `","reason":"` + reason + `"}}`
}

func TestModule_SeedThenReset(t *testing.T) {
	m := newModule(t)
	m.requireStatus(neverSeeded)
	m.refused("reset", http.StatusConflict, "Demo.NotSeeded")

	m.start("seed")
	m.requireStatus(seeded)
	m.refused("seed", http.StatusConflict, "Demo.AlreadySeeded")

	m.start("reset")
	m.requireStatus(neverSeeded)
	assert.Empty(t, m.org.Holds())
}

func TestModule_AFailedSeedCanBeReset(t *testing.T) {
	m := newModule(t)
	m.org.Refuse("POST /customers sakura-tokyo", http.StatusForbidden)
	m.start("seed")
	m.requireStatus(failed("seed", "forbidden", "true"))
	require.NotEmpty(t, m.org.Holds())

	m.start("reset")
	m.requireStatus(neverSeeded)
	assert.Empty(t, m.org.Holds())
}

func TestModule_AFailedSeedCanBeSeededAgain(t *testing.T) {
	m := newModule(t)
	m.org.Refuse("POST /customers sakura-tokyo", http.StatusServiceUnavailable)
	m.start("seed")
	m.requireStatus(failed("seed", "unavailable", "true"))
	m.start("seed")
	m.requireStatus(failed("seed", "unavailable", "true"))

	m.org.Accept()
	m.start("seed")
	m.requireStatus(seeded)
}

// TestModule_AFailedResetCanBeRunAgain, or be seeded over.
func TestModule_AFailedResetCanBeRunAgain(t *testing.T) {
	for _, next := range []struct{ path, want string }{{"reset", neverSeeded}, {"seed", seeded}} {
		t.Run(next.path, func(t *testing.T) {
			m := newModule(t)
			m.start("seed")
			m.org.Refuse("DELETE /customers/sakura-tokyo", http.StatusUnauthorized)
			m.start("reset")
			m.requireStatus(failed("reset", "session_expired", "true"))

			m.org.Accept()
			m.start(next.path)
			m.requireStatus(next.want)
		})
	}
}

// TestModule_AnInterruptedRunIsAFailure is a process that died during a seed,
// at first within its lease, then past it.
func TestModule_AnInterruptedRunIsAFailure(t *testing.T) {
	m := newModule(t)
	m.org.Refuse("POST /customers sakura-tokyo", http.StatusForbidden)
	m.start("seed")
	m.org.Accept()
	row := m.table.Row("org_demo")
	row.Status, row.StartedAt = "running", time.Now()
	m.table.Put("org_demo", row)

	m.requireStatus(`{"is_demo":true,"seeded":false,"seeding":true,"operation":"seed","resettable":true}`)
	m.refused("seed", http.StatusConflict, "Demo.SeedAlreadyRunning")
	m.refused("reset", http.StatusConflict, "Demo.ResetAlreadyRunning")

	row.StartedAt = time.Now().Add(-rundb.DefaultLeaseTTL - time.Second)
	m.table.Put("org_demo", row)
	m.requireStatus(failed("seed", "interrupted", "true"))
	m.start("seed")
	m.requireStatus(seeded)
}

// TestModule_RefusesACallerWhoCannotFinish answers before anything is written,
// in the organization or in the table.
func TestModule_RefusesACallerWhoCannotFinish(t *testing.T) {
	m := newModule(t)
	m.org.BillingOn()
	m.scopes = []string{"read:*"}
	m.refused("seed", http.StatusForbidden, "Demo.SeedForbidden")
	assert.Empty(t, m.org.Calls())
	m.requireStatus(neverSeeded)

	m.scopes = []string{
		"write:instances", "write:licenses", "write:customers", "write:deployment_zones", "write:releases", "write:components",
		"write:organizations", "write:tokens", "write:entitlements", "write:feature_flags", "write:metadata_fields",
	}
	m.refused("seed", http.StatusForbidden, "Demo.SeedForbidden")
	assert.Equal(t, []string{"GET /billing/capabilities"}, m.org.Calls(), "billing is on, and add-ons are out of reach")

	m.scopes = append(m.scopes, "write:addons", "write:vouchers")
	m.start("seed")
	m.scopes = []string{"read:*"}
	m.refused("reset", http.StatusForbidden, "Demo.ResetForbidden")
	m.requireStatus(seeded)
}

func TestModule_OnlyForADemoSandbox(t *testing.T) {
	m := newModule(t)
	m.flag = false
	m.refused("seed", http.StatusForbidden, "Demo.NotDemoInstance")
	m.refused("reset", http.StatusForbidden, "Demo.NotDemoInstance")
	m.requireStatus(`{"is_demo":false,"seeded":false,"seeding":false,"resettable":false}`)
}

func TestModule_UnreadableState(t *testing.T) {
	m := newModule(t)
	m.table.Fail(errors.New("connection refused"))
	m.refused("seed", http.StatusInternalServerError, "Demo.SeedUnavailable")
	m.refused("reset", http.StatusInternalServerError, "Demo.ResetUnavailable")
	assert.Empty(t, m.org.Calls())
}
