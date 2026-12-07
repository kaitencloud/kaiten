package config

import (
	"bytes"
	"errors"
	"io"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/goccy/go-yaml"
	"github.com/stretchr/testify/require"
)

func TestCloudChartPackages(t *testing.T) {
	helm, err := exec.LookPath("helm")
	if err != nil {
		t.Skip("helm is required to verify install and upgrade inventories")
	}
	for _, profile := range []struct {
		release string
		values  string
		overlay string
	}{
		{"kaiten-infra", "cloud-infra.yaml", ""},
		{"kaiten", "cloud-vendor.yaml", ""},
		{"kaiten", "cloud-fleet.yaml", ""},
		{"kaiten-infra", "cloud-infra.yaml", "cloud-existing-databases.yaml"},
		{"kaiten", "cloud-vendor.yaml", "cloud-existing-vendor.yaml"},
		{"kaiten", "cloud-fleet.yaml", "cloud-existing-fleet.yaml"},
	} {
		t.Run(profile.values+profile.overlay, func(t *testing.T) {
			out := t.TempDir()
			chart := filepath.Join("../../charts", profile.release)
			pkg, err := exec.Command(helm, "package", chart, "--destination", out).CombinedOutput()
			require.NoError(t, err, "%s", pkg)
			packageName, err := filepath.Glob(filepath.Join(out, profile.release+"-*.tgz"))
			require.NoError(t, err)
			require.Len(t, packageName, 1)
			args := []string{"template", profile.release, packageName[0], "--namespace", "fixture", "-f", filepath.Join(chart, "examples", profile.values)}
			if profile.overlay != "" {
				args = append(args, "-f", filepath.Join(chart, "examples", profile.overlay))
			}
			install, err := exec.Command(helm, args...).CombinedOutput()
			require.NoError(t, err, "%s", install)
			args = append(args, "--is-upgrade")
			upgrade, err := exec.Command(helm, args...).CombinedOutput()
			require.NoError(t, err, "%s", upgrade)
			require.Equal(t, string(install), string(upgrade), "install and upgrade render the same hooks and bindings")
			docs := chartInventory(t, install)
			for key, doc := range docs {
				if profile.overlay == "" {
					require.NotContains(t, doc.Name, "saas-api", key)
				}
				require.NotEqual(t, "Secret", doc.Kind, "no rendered secret values")
			}
			if profile.overlay != "" {
				assertExistingCloud(t, docs, string(install), profile.overlay)
			} else {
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

func TestCloudExistingBindingRefusals(t *testing.T) {
	helm, err := exec.LookPath("helm")
	if err != nil {
		t.Skip("helm is required")
	}
	for _, test := range []struct {
		release, base, overlay, setting, message string
	}{
		{"kaiten-infra", "cloud-infra.yaml", "cloud-existing-databases.yaml", "migrate.coreTargetFingerprint=", "requires migrate.coreTargetFingerprint"},
		{"kaiten-infra", "cloud-infra.yaml", "cloud-existing-databases.yaml", "cloud.database.eeMigration.key=cloud/database/core", "different Core and EE"},
		{"kaiten-infra", "cloud-infra.yaml", "cloud-existing-databases.yaml", "cloud.database.coreRuntime.key=cloud/database/ee", "reuse the attested migration provider bindings"},
		{"kaiten-infra", "cloud-infra.yaml", "cloud-existing-databases.yaml", "cloud.coreBaseline=20261201094500", "without cloud.coreBaseline"},
		{"kaiten-infra", "cloud-infra.yaml", "cloud-existing-databases.yaml", "cloud.database.cdc.username.key=", "cdc.username.key is required"},
		{"kaiten-infra", "cloud-infra.yaml", "cloud-existing-databases.yaml", "cloud.existingDatabases=false", "managed Cloud requires a reviewed"},
		// Without a digest, the default is the Community admin-tools at latest.
		{"kaiten-infra", "cloud-infra.yaml", "cloud-existing-databases.yaml", "migrate.image.reference=", "requires the Cloud admin-tools image"},
		{"kaiten", "cloud-vendor.yaml", "cloud-existing-vendor.yaml", "cloud.managed.enabled=true", "without managed provisioning"},
		{"kaiten", "cloud-vendor.yaml", "cloud-existing-vendor.yaml", "cloud.existingCredentials.secrets.kaiten-issued-tokens.token.key=unsafe", "must not replace infra bindings or durable"},
		{"kaiten", "cloud-vendor.yaml", "cloud-existing-vendor.yaml", "api.secret.existingSecret=orphan", "release-native infra runtime"},
		{"kaiten", "cloud-fleet.yaml", "cloud-existing-fleet.yaml", "cloud.existingCredentials.platformExport.enabled=true", "requires the vendor profile"},
	} {
		t.Run(test.setting, func(t *testing.T) {
			chart := filepath.Join("../../charts", test.release)
			flag := "--set-string"
			if strings.HasSuffix(test.setting, "=true") || strings.HasSuffix(test.setting, "=false") {
				flag = "--set"
			}
			// #nosec G204 -- helm template runs without a shell; all arguments are fixed test fixtures.
			output, err := exec.CommandContext(t.Context(), helm, "template", test.release, chart, "-f", filepath.Join(chart, "examples", test.base), "-f", filepath.Join(chart, "examples", test.overlay), flag, test.setting).CombinedOutput()
			require.Error(t, err)
			require.Contains(t, string(output), test.message)
		})
	}
}

// A deploy pins a Cloud install to one release by its tag, the way it pins a
// Community install: the images each Kaiten release tag publishes under
// ghcr.io/kaitencloud/cloud.
func TestCloudReleaseTagImages(t *testing.T) {
	helm, err := exec.LookPath("helm")
	if err != nil {
		t.Skip("helm is required")
	}
	for _, test := range []struct {
		release, base, overlay, settings string
		images                           []string
	}{
		{
			"kaiten-infra", "cloud-infra.yaml", "cloud-existing-databases.yaml",
			"migrate.image.reference=,migrate.image.repository=ghcr.io/kaitencloud/cloud/admin-tools,migrate.image.tag=26.12.0-rc.1",
			[]string{"ghcr.io/kaitencloud/cloud/admin-tools:26.12.0-rc.1"},
		},
		{
			"kaiten", "cloud-vendor.yaml", "",
			"cloud.images.api=,cloud.images.console=,cloud.images.adminTools=,cloud.images.registry=ghcr.io/kaitencloud/cloud,cloud.images.tag=26.12.0-rc.1",
			[]string{
				"ghcr.io/kaitencloud/cloud/api:26.12.0-rc.1",
				"ghcr.io/kaitencloud/cloud/console:26.12.0-rc.1",
				"ghcr.io/kaitencloud/cloud/admin-tools:26.12.0-rc.1",
			},
		},
	} {
		t.Run(test.release, func(t *testing.T) {
			chart := filepath.Join("../../charts", test.release)
			args := []string{"template", test.release, chart, "--namespace", "fixture", "-f", filepath.Join(chart, "examples", test.base)}
			if test.overlay != "" {
				args = append(args, "-f", filepath.Join(chart, "examples", test.overlay))
			}
			args = append(args, "--set-string", test.settings)
			// #nosec G204 -- helm template runs without a shell; all arguments are fixed test fixtures.
			output, err := exec.CommandContext(t.Context(), helm, args...).CombinedOutput()
			require.NoError(t, err, "%s", output)
			for _, image := range test.images {
				require.Contains(t, string(output), "image: \""+image+"\"")
			}
			require.NotContains(t, string(output), "@sha256:")
		})
	}
}

func assertExistingCloud(t *testing.T, docs map[string]chartInventoryItem, manifest, overlay string) {
	t.Helper()
	switch overlay {
	case "cloud-existing-databases.yaml":
		assertHook(t, docs["Job/kaiten-infra-migrate"], "0")
		for _, name := range []string{"kaiten-infra-core-ddl", "kaiten-infra-ee-ddl"} {
			assertHook(t, docs["ExternalSecret/"+name], "-10")
		}
		for _, name := range []string{"kaiten-infra-core-runtime", "kaiten-infra-ee-runtime", "kaiten-infra-cdc"} {
			require.Contains(t, docs, "ExternalSecret/"+name)
			require.Empty(t, docs["ExternalSecret/"+name].Annotations)
		}
		require.Contains(t, manifest, "--allow-core-pending=20261202100000")
		require.NotContains(t, manifest, "--core-baseline=")
		require.NotContains(t, manifest, "--outbox-publication=")
		require.NotContains(t, manifest, "--cdc-role=")
		require.Contains(t, manifest, "secretKey: \"username\"")
		require.Contains(t, docs, "Queue/kaiten-infra-rabbitmq-saas-api-kaiten-events")
		require.NotContains(t, docs, "Exchange/kaiten-infra-rabbitmq-dlq")
	case "cloud-existing-vendor.yaml":
		for _, name := range []string{"kaiten-clerk-applications", "kaiten-svix-environments", "kaiten-signing"} {
			require.Contains(t, docs, "ExternalSecret/"+name)
		}
		export := docs["PushSecret/kaiten-platform-export"]
		require.Equal(t, "IfNotExists", export.Spec["updatePolicy"])
		require.Equal(t, "None", export.Spec["deletionPolicy"])
		require.Contains(t, manifest, "kaiten-issued-tokens")
		require.Contains(t, manifest, "kaiten-platform-credential")
		for _, doc := range docs {
			require.NotEqual(t, "Job", doc.Kind)
		}
	case "cloud-existing-fleet.yaml":
		require.Contains(t, docs, "ExternalSecret/kaiten-fleet-runtime")
		for _, doc := range docs {
			require.NotEqual(t, "PushSecret", doc.Kind)
			require.NotEqual(t, "Job", doc.Kind)
		}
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
