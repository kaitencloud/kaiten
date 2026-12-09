-- name: GetOrganizationConnectorOAuth :one
-- The record of an organization's OAuth connection to a connector (CR-003):
-- the provider account, its mode, and whether the connection is lost. Core
-- reads it; the Cloud edition's exchange and token store write it.
SELECT organization_id, connector_name, external_account_id, livemode, status,
       lost_at, lost_reason, connected_at
FROM organization_connector_oauth
WHERE organization_id = sqlc.arg(organization_id)
  AND connector_name = sqlc.arg(connector_name);
