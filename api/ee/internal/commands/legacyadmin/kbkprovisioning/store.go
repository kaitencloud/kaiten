package kbkprovisioning

import (
	"context"

	"k8s.io/client-go/kubernetes"

	"github.com/kaitencloud/kaiten/api/ee/internal/commands/legacyadmin/svixprovisioning"
)

// secretStore keeps every credential this deployment issues in one
// Kubernetes Secret, one key per consumer. One Secret rather than one per
// consumer because adding a fleet should add a key, not a chart resource:
// the chart declares a PushSecret per zone that mirrors its key into AWS
// Secrets Manager, which is where a standalone fleet's ExternalSecret reads
// it from. The consumers that live in this cluster -- saas-api -- read
// their key straight off this Secret.
//
// The two helpers it delegates to are the same ones the Svix bootstrap uses
// for its own token, and they already do exactly this: a missing Secret
// reads as empty, and a write preserves the keys it does not touch.
type secretStore struct {
	client    kubernetes.Interface
	namespace string
	name      string
}

// NewSecretStore returns the SecretStore backed by namespace/name.
func NewSecretStore(client kubernetes.Interface, namespace, name string) SecretStore {
	return secretStore{client: client, namespace: namespace, name: name}
}

func (s secretStore) Get(ctx context.Context, key string) (string, error) {
	return svixprovisioning.ExistingTokenFromSecret(ctx, s.client, s.namespace, s.name, key)
}

func (s secretStore) Put(ctx context.Context, key, value string) error {
	return svixprovisioning.UpsertTokenSecret(ctx, s.client, s.namespace, s.name, key, value)
}
