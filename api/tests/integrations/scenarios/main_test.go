package scenarios_test

import (
	"os"
	"testing"

	"github.com/kaitencloud/kaiten/api/config"
	"github.com/kaitencloud/kaiten/api/tests"
)

var (
	testDb *tests.TestDatabase
	// testServer has billing enabled, and no licensing authority to ask: the
	// organization is sold billing, as in a self-hosted deployment.
	testServer *tests.TestServer
)

func TestMain(m *testing.M) {
	os.Exit(run(m))
}

func run(m *testing.M) int {
	var err error
	testDb, err = tests.NewTestDatabase()
	if err != nil {
		panic("failed to setup test database: " + err.Error())
	}
	defer testDb.TearDown()

	testServer = tests.NewTestServer(testDb, tests.TestServerOptions{
		ConfigOverride: func(cfg *config.Config) {
			cfg.Billing.Enabled = true
			// A scenario that needs a period to end waits for it; the job would
			// close it behind the scenario's back.
			cfg.Billing.PeriodClose.Interval = -1
			// No provider is connected, so a push pass would only put the
			// invoices off.
			cfg.Billing.Push.Interval = -1
		},
	})
	defer func() { _ = testServer.Close() }()

	return m.Run()
}
