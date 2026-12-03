package kbkprovisioning_test

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/client-go/kubernetes/fake"

	"github.com/kaitencloud/kaiten/api/ee/internal/commands/legacyadmin/kbkprovisioning"
)

const (
	testNamespace     = "kaiten"
	testConfigMapName = "kaiten-platform-identity"
	testExternalID    = "org_2abcDEF"
)

func TestUpsertPlatformIdentityCreatesTheConfigMap(t *testing.T) {
	client := fake.NewClientset()

	err := kbkprovisioning.UpsertPlatformIdentity(t.Context(), client, testNamespace, testConfigMapName,
		testExternalID, testOrganizationID)

	require.NoError(t, err)

	configMap, err := client.CoreV1().ConfigMaps(testNamespace).Get(t.Context(), testConfigMapName, metav1.GetOptions{})
	require.NoError(t, err)
	assert.Equal(t, testExternalID, configMap.Data[kbkprovisioning.PlatformIdentityExternalIDKey])
	assert.Equal(t, testOrganizationID, configMap.Data[kbkprovisioning.PlatformIdentityOrgIDKey])
}

// Re-running the bootstrap must converge on the current ids rather than
// conflict, and must leave alone whatever else shares the ConfigMap.
func TestUpsertPlatformIdentityUpdatesAnExistingConfigMap(t *testing.T) {
	client := fake.NewClientset(&corev1.ConfigMap{
		ObjectMeta: metav1.ObjectMeta{Name: testConfigMapName, Namespace: testNamespace},
		Data: map[string]string{
			kbkprovisioning.PlatformIdentityExternalIDKey: "org_stale",
			kbkprovisioning.PlatformIdentityOrgIDKey:      "00000000-0000-0000-0000-000000000001",
			"someoneElsesKey":                             "left alone",
		},
	})

	err := kbkprovisioning.UpsertPlatformIdentity(t.Context(), client, testNamespace, testConfigMapName,
		testExternalID, testOrganizationID)

	require.NoError(t, err)

	configMap, err := client.CoreV1().ConfigMaps(testNamespace).Get(t.Context(), testConfigMapName, metav1.GetOptions{})
	require.NoError(t, err)
	assert.Equal(t, testExternalID, configMap.Data[kbkprovisioning.PlatformIdentityExternalIDKey])
	assert.Equal(t, testOrganizationID, configMap.Data[kbkprovisioning.PlatformIdentityOrgIDKey])
	assert.Equal(t, "left alone", configMap.Data["someoneElsesKey"])
}

func TestUpsertPlatformIdentityFillsAnEmptyConfigMap(t *testing.T) {
	client := fake.NewClientset(&corev1.ConfigMap{
		ObjectMeta: metav1.ObjectMeta{Name: testConfigMapName, Namespace: testNamespace},
	})

	err := kbkprovisioning.UpsertPlatformIdentity(t.Context(), client, testNamespace, testConfigMapName,
		testExternalID, testOrganizationID)

	require.NoError(t, err)

	configMap, err := client.CoreV1().ConfigMaps(testNamespace).Get(t.Context(), testConfigMapName, metav1.GetOptions{})
	require.NoError(t, err)
	assert.Len(t, configMap.Data, 2)
}
