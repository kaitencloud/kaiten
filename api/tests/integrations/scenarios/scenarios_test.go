package scenarios_test

import (
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

// scenariosDir is where the scenario files are, from this package. The
// SCENARIOS_DIR environment variable points the test at another folder: to
// play a scenario being drafted, or a mutated copy of one.
const scenariosDir = "../../scenarios"

// TestScenarios plays each scenario file against the real handlers and
// Postgres. The same files are played against the console's mock by
// app/src/__tests__/shared-scenarios.test.ts, and against the real API behind
// the gateway by app/e2e/stack/shared-scenarios.stack.spec.ts: this side is the
// reference, and when the API's behaviour changes it is the scenario that
// changes first.
//
// The scenarios run one after the other, never in parallel: they share the
// server, the database is reset between them, and the time they wait for is
// real. A scenario that validates a voucher spends from a rate limit the
// server keeps across scenarios (60 a minute), so keep those calls few.
func TestScenarios(t *testing.T) {
	dir := scenariosDir
	if override := os.Getenv("SCENARIOS_DIR"); override != "" {
		dir = override
	}
	scenarios, err := loadScenarios(dir)
	require.NoError(t, err)

	for _, sc := range scenarios {
		t.Run(sc.Name, func(t *testing.T) {
			t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
			p := &player{t: t, vars: map[string]string{}, now: databaseNow(t)}
			if usesStartAtSoon(sc) {
				if _, ok := startAtSoonAt(p.now()); !ok {
					t.Skip("no startAt makes a monthly period end within seconds on the 29th to the 31st")
				}
			}

			for i, st := range sc.Setup {
				if diffs := p.play(st); len(diffs) > 0 {
					t.Fatalf("setup %d: %s", i+1, strings.Join(diffs, "\n    "))
				}
			}
			for i, st := range sc.Steps {
				if diffs := p.play(st); len(diffs) > 0 {
					t.Errorf("step %d%s: %s", i+1, noteOf(st), strings.Join(diffs, "\n    "))
				}
			}
		})
	}
}

func noteOf(st step) string {
	if st.Note == "" {
		return ""
	}
	return " (" + st.Note + ")"
}

func usesStartAtSoon(sc scenario) bool {
	for _, group := range [][]step{sc.Setup, sc.Steps} {
		for _, st := range group {
			if stepUses(st, startAtSoon) {
				return true
			}
		}
	}
	return false
}

// stepUses says whether the step reads the {variable} called name, in its call,
// its body or what it expects.
func stepUses(st step, name string) bool {
	used := placeholders(st.Call, nil)
	used = placeholders(st.Body, used)
	if st.Expect != nil {
		used = expectPlaceholders(*st.Expect, used)
	}
	for _, d := range st.Deviations {
		used = expectPlaceholders(d.Expect, used)
	}
	return slices.Contains(used, name)
}
