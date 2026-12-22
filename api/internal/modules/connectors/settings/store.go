package settings

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/vault"
)

const defaultConnectorsBasePath = "kaiten/connectors"

var ErrNotFound = errors.New("connector settings not found")

type Store struct {
	basePath string
}

func NewStore(basePath string) *Store {
	trimmed := strings.Trim(strings.TrimSpace(basePath), "/")
	if trimmed == "" {
		trimmed = defaultConnectorsBasePath
	}

	return &Store{basePath: trimmed}
}

func (s *Store) Get(ctx context.Context, organizationID uuid.UUID, connectorName string) (map[string]any, error) {
	client, err := vault.NewClientForPath(s.secretPath(organizationID, connectorName))
	if err != nil {
		return nil, err
	}

	data, err := client.ReadSecretAny(ctx)
	if err != nil {
		return nil, err
	}

	if len(data) == 0 {
		return nil, ErrNotFound
	}

	return cloneMap(data), nil
}

func (s *Store) Upsert(ctx context.Context, organizationID uuid.UUID, connectorName string, data map[string]any) error {
	client, err := vault.NewClientForPath(s.secretPath(organizationID, connectorName))
	if err != nil {
		return err
	}

	return client.WriteSecretAny(ctx, cloneMap(data))
}

// Replace stores data as the connector's settings exactly. Upsert merges
// into what is stored, so a member it leaves out survives; Replace is how a
// member goes, such as the key when a connection stops being made with one
// (CR-003).
func (s *Store) Replace(ctx context.Context, organizationID uuid.UUID, connectorName string, data map[string]any) error {
	client, err := vault.NewClientForPath(s.secretPath(organizationID, connectorName))
	if err != nil {
		return err
	}

	return client.ReplaceSecretAny(ctx, cloneMap(data))
}

func (s *Store) Delete(ctx context.Context, organizationID uuid.UUID, connectorName string) error {
	client, err := vault.NewClientForPath(s.secretPath(organizationID, connectorName))
	if err != nil {
		return err
	}

	return client.DeleteSecret(ctx)
}

// OrganizationPath is the Vault path every connector's secrets of the
// organization are kept under: what to delete by hand when they could not
// be deleted for it.
func (s *Store) OrganizationPath(organizationID uuid.UUID) string {
	return s.basePath + "/" + organizationID.String()
}

func (s *Store) secretPath(organizationID uuid.UUID, connectorName string) string {
	return fmt.Sprintf("%s/%s/settings", s.OrganizationPath(organizationID), strings.TrimSpace(connectorName))
}

func cloneMap(input map[string]any) map[string]any {
	if input == nil {
		return map[string]any{}
	}

	cloned := make(map[string]any, len(input))
	for key, value := range input {
		cloned[key] = value
	}

	return cloned
}
