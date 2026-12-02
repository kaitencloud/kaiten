package svixprovisioning

import (
	"context"
	"fmt"

	corev1 "k8s.io/api/core/v1"
	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/client-go/kubernetes"
	"k8s.io/client-go/rest"
)

// NewInClusterClient builds a Kubernetes client from the pod's own
// ServiceAccount.
func NewInClusterClient() (kubernetes.Interface, error) {
	cfg, err := rest.InClusterConfig()
	if err != nil {
		return nil, fmt.Errorf("load in-cluster kubernetes config: %w", err)
	}
	client, err := kubernetes.NewForConfig(cfg)
	if err != nil {
		return nil, fmt.Errorf("build kubernetes client: %w", err)
	}
	return client, nil
}

// ExistingTokenFromSecret returns the value of key in namespace/secretName,
// or "" if the Secret or key doesn't exist yet. There's no way to read an
// already-minted Svix token back from the Svix API itself (Management
// Authentication's token Read is write-once), so this Secret IS the source
// of truth for "do we already have a token" - check it before minting a new
// one, otherwise every Helm upgrade would mint (and orphan) a fresh token.
func ExistingTokenFromSecret(ctx context.Context, client kubernetes.Interface, namespace, secretName, key string) (string, error) {
	secret, err := client.CoreV1().Secrets(namespace).Get(ctx, secretName, metav1.GetOptions{})
	if err != nil {
		if apierrors.IsNotFound(err) {
			return "", nil
		}
		return "", fmt.Errorf("get secret %q: %w", secretName, err)
	}
	return string(secret.Data[key]), nil
}

// UpsertTokenSecret creates or updates namespace/secretName with key=value,
// preserving any other keys already present.
func UpsertTokenSecret(ctx context.Context, client kubernetes.Interface, namespace, secretName, key, value string) error {
	secretsClient := client.CoreV1().Secrets(namespace)

	secret := &corev1.Secret{
		ObjectMeta: metav1.ObjectMeta{
			Name:      secretName,
			Namespace: namespace,
		},
		Type: corev1.SecretTypeOpaque,
		StringData: map[string]string{
			key: value,
		},
	}

	if _, err := secretsClient.Create(ctx, secret, metav1.CreateOptions{}); err == nil {
		return nil
	} else if !apierrors.IsAlreadyExists(err) {
		return fmt.Errorf("create secret %q: %w", secretName, err)
	}

	existing, err := secretsClient.Get(ctx, secretName, metav1.GetOptions{})
	if err != nil {
		return fmt.Errorf("get existing secret %q: %w", secretName, err)
	}

	if existing.StringData == nil {
		existing.StringData = map[string]string{}
	}
	existing.StringData[key] = value
	if existing.Data != nil {
		delete(existing.Data, key)
	}

	if _, err := secretsClient.Update(ctx, existing, metav1.UpdateOptions{}); err != nil {
		return fmt.Errorf("update secret %q: %w", secretName, err)
	}
	return nil
}
