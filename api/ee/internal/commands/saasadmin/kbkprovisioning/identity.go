package kbkprovisioning

import (
	"context"
	"fmt"

	corev1 "k8s.io/api/core/v1"
	k8serrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/client-go/kubernetes"
)

// Keys of the platform identity ConfigMap.
const (
	// PlatformIdentityExternalIDKey holds the Clerk organization id
	// ("org_..."), which is the vendor organization's external identity.
	PlatformIdentityExternalIDKey = "platformOrgExternalId"

	// PlatformIdentityOrgIDKey holds the Kaiten organization id derived
	// from it -- the id KbK's own API compares against when deciding
	// whether a request is the vendor metering itself.
	PlatformIdentityOrgIDKey = "platformOrgId"
)

// UpsertPlatformIdentity publishes the vendor organization's two ids for
// the KbK API to consume.
//
// A ConfigMap rather than a Secret because neither id authorizes anything:
// they are the identity of one tenant among many, and the API needs them
// only to recognise its own. A ConfigMap rather than a Helm value because
// the Clerk id is assigned when the organization is created, so nobody can
// write it into a values file before the deployment that creates it has
// run.
func UpsertPlatformIdentity(ctx context.Context, client kubernetes.Interface, namespace, name, externalID, organizationID string) error {
	return publishPlatformIdentity(ctx, client, namespace, name, externalID, organizationID, false)
}

// PublishFirstPlatformIdentity records the first verified binding without
// overwriting a concurrent or pre-existing ConfigMap.
func PublishFirstPlatformIdentity(ctx context.Context, client kubernetes.Interface, namespace, name, externalID, organizationID string) error {
	return publishPlatformIdentity(ctx, client, namespace, name, externalID, organizationID, true)
}

func publishPlatformIdentity(ctx context.Context, client kubernetes.Interface, namespace, name, externalID, organizationID string, firstOnly bool) error {
	data := map[string]string{
		PlatformIdentityExternalIDKey: externalID,
		PlatformIdentityOrgIDKey:      organizationID,
	}

	configMaps := client.CoreV1().ConfigMaps(namespace)

	_, err := configMaps.Create(ctx, &corev1.ConfigMap{
		ObjectMeta: metav1.ObjectMeta{Name: name, Namespace: namespace},
		Data:       data,
	}, metav1.CreateOptions{})
	if err == nil {
		return nil
	}
	if firstOnly || !k8serrors.IsAlreadyExists(err) {
		return fmt.Errorf("create configmap %q: %w", name, err)
	}

	existing, err := configMaps.Get(ctx, name, metav1.GetOptions{})
	if err != nil {
		return fmt.Errorf("get configmap %q: %w", name, err)
	}

	// Merged rather than replaced: this command owns these two keys, not
	// the whole ConfigMap, and something else may legitimately have added
	// its own.
	if existing.Data == nil {
		existing.Data = make(map[string]string, len(data))
	}
	for key, value := range data {
		existing.Data[key] = value
	}

	if _, err := configMaps.Update(ctx, existing, metav1.UpdateOptions{}); err != nil {
		return fmt.Errorf("update configmap %q: %w", name, err)
	}

	return nil
}

// ReadPlatformIdentity reads back what UpsertPlatformIdentity published.
//
// A command that operates on the vendor's organization AFTER bootstrap --
// rotating a credential, for instance -- needs the organization id and has no
// business re-deriving it: deriving it means holding the Clerk secret key, and
// the bootstrap Job is deliberately the only pod in the deployment that does.
// The ConfigMap is the published answer, so read it.
func ReadPlatformIdentity(ctx context.Context, client kubernetes.Interface, namespace, name string) (externalID, organizationID string, err error) {
	configMap, err := client.CoreV1().ConfigMaps(namespace).Get(ctx, name, metav1.GetOptions{})
	if err != nil {
		if k8serrors.IsNotFound(err) {
			return "", "", fmt.Errorf("configmap %q not found: the deployment has not been bootstrapped yet", name)
		}

		return "", "", fmt.Errorf("get configmap %q: %w", name, err)
	}

	externalID = configMap.Data[PlatformIdentityExternalIDKey]
	organizationID = configMap.Data[PlatformIdentityOrgIDKey]
	if organizationID == "" {
		return "", "", fmt.Errorf("configmap %q holds no %q", name, PlatformIdentityOrgIDKey)
	}

	return externalID, organizationID, nil
}
