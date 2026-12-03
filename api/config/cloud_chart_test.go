package config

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

func TestManagedCloudChartPackages(t *testing.T) {
	helm, err := exec.LookPath("helm")
	if err != nil {
		t.Skip("helm is required to verify install and upgrade inventories")
	}
	for _, profile := range []struct {
		release string
		values  string
	}{
		{"kaiten-infra", "cloud-infra.yaml"},
		{"kaiten", "cloud-vendor.yaml"},
		{"kaiten", "cloud-fleet.yaml"},
	} {
		t.Run(profile.values, func(t *testing.T) {
			out := t.TempDir()
			chart := filepath.Join("../../charts", profile.release)
			pkg, err := exec.Command(helm, "package", chart, "--destination", out).CombinedOutput()
			require.NoError(t, err, "%s", pkg)
			packageName, err := filepath.Glob(filepath.Join(out, profile.release+"-*.tgz"))
			require.NoError(t, err)
			require.Len(t, packageName, 1)
			args := []string{"template", profile.release, packageName[0], "--namespace", "fixture", "-f", filepath.Join(chart, "examples", profile.values)}
			install, err := exec.Command(helm, args...).CombinedOutput()
			require.NoError(t, err, "%s", install)
			args = append(args, "--is-upgrade")
			upgrade, err := exec.Command(helm, args...).CombinedOutput()
			require.NoError(t, err, "%s", upgrade)
			require.Equal(t, string(install), string(upgrade), "install and upgrade render the same hooks and bindings")
			docs := chartInventory(t, install)
			for key, doc := range docs {
				require.NotContains(t, doc.Name, "saas-api", key)
				require.NotEqual(t, "Secret", doc.Kind, "no rendered secret values")
			}
			switch profile.values {
			case "cloud-infra.yaml":
				assertHook(t, docs["Job/kaiten-infra-migrate"], "0")
				assertHook(t, docs["ExternalSecret/kaiten-infra-core-ddl"], "-10")
				assertHook(t, docs["ExternalSecret/kaiten-infra-ee-ddl"], "-10")
				for _, name := range []string{"kaiten-infra-core-runtime", "kaiten-infra-ee-runtime", "kaiten-infra-cdc"} {
					require.Empty(t, docs["ExternalSecret/"+name].Annotations)
					require.Contains(t, docs, "ExternalSecret/"+name)
				}
				require.Contains(t, docs, "Binding/kaiten-infra-rabbitmq-kaiten-api-kaiten-events-dlq")
				require.Contains(t, docs, "DebeziumServer/kaiten-infra-debezium-server")
			case "cloud-vendor.yaml":
				assertHook(t, docs["Role/kaiten-vendor-provision"], "-20")
				assertHook(t, docs["ExternalSecret/kaiten-vendor-bootstrap-inputs"], "-10")
				assertHook(t, docs["Job/kaiten-vendor-provision"], "0")
				for _, name := range []string{"kaiten-platform-export", "kaiten-zone-example"} {
					require.Contains(t, docs, "PushSecret/"+name)
					require.Empty(t, docs["PushSecret/"+name].Annotations)
					require.Equal(t, "IfNotExists", docs["PushSecret/"+name].Spec["updatePolicy"])
					require.Equal(t, "None", docs["PushSecret/"+name].Spec["deletionPolicy"])
				}
			case "cloud-fleet.yaml":
				require.Contains(t, docs, "ExternalSecret/kaiten-fleet-runtime")
				for _, doc := range docs {
					require.NotEqual(t, "PushSecret", doc.Kind)
					require.NotEqual(t, "Job", doc.Kind)
					require.NotContains(t, doc.Name, "vendor-provision")
				}
			}
			if profile.release == "kaiten" {
				require.Contains(t, docs, "Deployment/kaiten-api")
				require.Contains(t, docs, "Component/rabbitmq-pubsub")
				require.Contains(t, string(install), "kaiten-infra-core-runtime")
				require.Contains(t, string(install), "kaiten-infra-ee-runtime")
				require.NotContains(t, string(install), "kaiten-infra-core-ddl")
			}
		})
	}
}

type chartObject struct {
	Kind     string
	Metadata struct {
		Name        string
		Annotations map[string]string
	} `yaml:"metadata"`
	Spec map[string]any
}

type chartInventoryItem struct {
	Name, Kind  string
	Annotations map[string]string
	Spec        map[string]any
}

func chartInventory(t *testing.T, manifest []byte) map[string]chartInventoryItem {
	t.Helper()
	dec := yaml.NewDecoder(bytes.NewReader(manifest))
	objects := map[string]chartInventoryItem{}
	for {
		var obj chartObject
		err := dec.Decode(&obj)
		if errors.Is(err, io.EOF) {
			return objects
		}
		require.NoError(t, err)
		if obj.Kind == "" {
			continue
		}
		key := obj.Kind + "/" + obj.Metadata.Name
		require.NotContains(t, objects, key, "duplicate resource or hook")
		objects[key] = chartInventoryItem{obj.Metadata.Name, obj.Kind, obj.Metadata.Annotations, obj.Spec}
	}
}

func assertHook(t *testing.T, doc chartInventoryItem, weight string) {
	t.Helper()
	require.Equal(t, "pre-install,pre-upgrade", doc.Annotations["helm.sh/hook"])
	require.Equal(t, weight, doc.Annotations["helm.sh/hook-weight"])
}
