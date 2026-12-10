package architecture_test

import (
	"os/exec"
	"slices"
	"strings"
	"testing"
)

// The API may read the schema version, but only the admin executable links
// migration commands/DDL. Conversely, admin does not link the HTTP transport.
func TestMigrationDriverIsSeparateFromAPI(t *testing.T) {
	const module = "github.com/kaitencloud/kaiten/api"
	const driver = module + "/internal/infrastructure/database/migrate"
	const goose = "github.com/pressly/goose/v3"
	const admin = module + "/internal/admin"
	const serve = module + "/internal/serve"
	const transport = module + "/internal/infrastructure/http/server"
	const ee = module + "/ee"

	for _, tc := range []struct {
		target     string
		wantDriver bool
	}{
		{"cmd/server", false},
		{"cmd/admin-tools", true},
	} {
		t.Run(tc.target, func(t *testing.T) {
			//nolint:gosec // The package is selected only from the fixed table above.
			cmd := exec.CommandContext(t.Context(), "go", "list", "-mod=readonly", "-deps", "./"+tc.target)
			cmd.Dir = "../.." // api module root
			cmd.Env = append(cmd.Environ(), "GOWORK=off")
			out, err := cmd.CombinedOutput()
			if err != nil {
				t.Fatalf("loading %s dependencies: %v\n%s", tc.target, err, out)
			}
			deps := strings.Fields(string(out))
			if !slices.Contains(deps, module+"/"+tc.target) {
				t.Fatalf("go list did not inspect the %s entrypoint", tc.target)
			}
			for _, pkg := range []string{driver, goose, admin} {
				if slices.Contains(deps, pkg) != tc.wantDriver {
					t.Errorf("%s dependency on %s: want %t", tc.target, pkg, tc.wantDriver)
				}
			}
			for _, pkg := range []string{serve, transport} {
				if slices.Contains(deps, pkg) == tc.wantDriver {
					t.Errorf("%s dependency on %s: want %t", tc.target, pkg, !tc.wantDriver)
				}
			}
			for _, pkg := range deps {
				if pkg == ee || strings.HasPrefix(pkg, ee+"/") {
					t.Errorf("Community command %s depends on restricted package %s", tc.target, pkg)
				}
			}
		})
	}
}
