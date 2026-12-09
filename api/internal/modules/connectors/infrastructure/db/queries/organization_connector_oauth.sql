-- name: GetOrganizationConnectorOAuth :one
-- The record of an organization's OAuth connection to a connector (CR-003):
-- the provider account, its mode, and whether the connection is lost. Core
-- reads it; the Cloud edition's exchange and token store write it.
SELECT organization_id, connector_name, external_account_id, livemode, status,
       lost_at, lost_reason, connected_at
FROM organization_connector_oauth
WHERE organization_id = sqlc.arg(organization_id)
  AND connector_name = sqlc.arg(connector_name);


-- name: MarkOrganizationConnectorOAuthLost :one
-- No credential Kaiten holds reaches the account any more (CR-003 §5). The
-- Cloud edition's token store writes it, in the transaction that announces
-- it. Only an ACTIVE connection becomes LOST: a loss is announced once, and
-- no row comes back when the connection was already lost or has no record.
UPDATE organization_connector_oauth
SET status      = 'LOST',
    lost_at     = sqlc.arg(now),
    lost_reason = sqlc.arg(reason),
    updated_at  = sqlc.arg(now)
WHERE organization_id = sqlc.arg(organization_id)
  AND connector_name = sqlc.arg(connector_name)
  AND status = 'ACTIVE'
RETURNING livemode;
