package legacyadmin

import (
	"strings"
	"testing"
)

// The two mode flags are what makes the compose split possible, so the thing
// worth asserting is that they cannot both be on: a run that both skipped the
// fixture and did only the fixture would do nothing at all, and would exit 0
// saying so.
func TestKbkBootstrapLocalModesAreMutuallyExclusive(t *testing.T) {
	t.Parallel()

	cmd := buildKbkBootstrapLocalCmd()
	cmd.SetArgs([]string{"--skip-tracked-instances", "--only-tracked-instances"})
	cmd.SilenceUsage, cmd.SilenceErrors = true, true
	cmd.SetOut(new(strings.Builder))
	cmd.SetErr(new(strings.Builder))

	err := cmd.Execute()
	if err == nil {
		t.Fatal("expected the two mode flags to be refused together")
	}
	for _, want := range []string{"skip-tracked-instances", "only-tracked-instances"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error %q does not name %q", err, want)
		}
	}
}

// A fixture-only run writes no credential, so it must not demand the path one
// would be written to. Compose relies on this: the fixture service carries only
// the variables it actually uses.
func TestKbkBootstrapLocalConfigRequiresTheTokenFileOnlyWhenItWritesOne(t *testing.T) {
	for _, tc := range []struct {
		name    string
		opts    kbkBootstrapLocalOptions
		wantErr bool
	}{
		{name: "full run", opts: kbkBootstrapLocalOptions{}, wantErr: true},
		{
			name:    "configuration only",
			opts:    kbkBootstrapLocalOptions{skipTrackedInstances: true},
			wantErr: true,
		},
		{
			name:    "fixture only",
			opts:    kbkBootstrapLocalOptions{onlyTrackedInstances: true},
			wantErr: false,
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("KAITEN_CORE_API_URL", "http://envoy/api")
			t.Setenv("KAITEN_PLATFORM_API_URL", "http://api:6001/api")
			t.Setenv("KAITEN_PLATFORM_TOKEN_FILE", "/dogfood/platform-token")
			t.Setenv("KAITEN_METERED_TOKEN_FILE", "")

			cfg, err := loadKbkBootstrapLocalConfig(tc.opts)
			switch {
			case tc.wantErr && err == nil:
				t.Fatal("expected KAITEN_METERED_TOKEN_FILE to be required")
			case tc.wantErr:
				if !strings.Contains(err.Error(), "KAITEN_METERED_TOKEN_FILE") {
					t.Fatalf("error %q does not name the missing variable", err)
				}
			case err != nil:
				t.Fatalf("unexpected error: %v", err)
			case cfg.organizationExternalID != defaultLocalOrganizationExternalID:
				t.Fatalf("organization external id = %q, want the local default", cfg.organizationExternalID)
			}
		})
	}
}
