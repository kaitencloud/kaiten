package legacyadmin

import (
	"bytes"
	"errors"
	"io"
	"os/exec"
	"path/filepath"
	"testing"

	"github.com/goccy/go-yaml"
	"github.com/stretchr/testify/require"
)

// Check the chart's wire format against the same parser the hook will use,
// without invoking the command or touching an external provider.
func TestManagedVendorChartBootstrapContract(t *testing.T) {
	helm, err := exec.LookPath("helm")
	if err != nil {
		t.Skip("helm is required for the chart-to-command contract test")
	}
	chart := filepath.Join("../../../../../charts/kaiten")
	manifest, err := exec.Command(helm, "template", "kaiten", chart, "-n", "fixture",
		"-f", filepath.Join(chart, "examples/cloud-vendor.yaml"), "--show-only", "templates/cloud/vendor-provision.yaml").CombinedOutput()
	require.NoError(t, err, "%s", manifest)
	dec := yaml.NewDecoder(bytes.NewReader(manifest))
	for {
		var doc struct {
			Kind string
			Spec struct {
				Template struct {
					Spec struct {
						Containers []struct {
							Args []string
							Env  []struct{ Name, Value string }
						}
					}
				}
			}
		}
		err := dec.Decode(&doc)
		require.False(t, errors.Is(err, io.EOF), "vendor provision Job was not rendered")
		require.NoError(t, err)
		if doc.Kind != "Job" {
			continue
		}
		require.Len(t, doc.Spec.Template.Spec.Containers, 1)
		job := doc.Spec.Template.Spec.Containers[0]
		require.Equal(t, []string{"kbk-bootstrap", "--ensure-local"}, job.Args)
		for _, key := range []string{"SVIX_OPENAPI_SPEC_URL", "SVIX_OPENAPI_SPEC_FILE", "KBK_CLERK_PLATFORM_ORG_HINT"} {
			t.Setenv(key, "")
		}
		for _, setting := range job.Env {
			if setting.Value != "" {
				t.Setenv(setting.Name, setting.Value)
			}
		}
		t.Setenv("POD_NAMESPACE", "fixture")
		cfg, err := loadKbkEnsureConfig()
		require.NoError(t, err)
		require.Equal(t, "kaiten-platform-credential", cfg.platformSecret)
		require.Len(t, cfg.registrations, 1)
		require.Equal(t, "example", cfg.registrations[0].DeploymentZoneSlug)
		return
	}
}
