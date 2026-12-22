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


-- name: UpsertOrganizationConnectorOAuth :exec
-- The record of a connection the Cloud edition's exchange just made (CR-003
-- §4): ACTIVE on its account and mode, whatever it was before.
INSERT INTO organization_connector_oauth (organization_id, connector_name, external_account_id, livemode, status,
                                          connected_at, connected_by, created_at, updated_at)
VALUES (sqlc.arg(organization_id), sqlc.arg(connector_name), sqlc.arg(external_account_id), sqlc.arg(livemode), 'ACTIVE',
        sqlc.arg(now), sqlc.arg(connected_by), sqlc.arg(now), sqlc.arg(now))
ON CONFLICT (organization_id, connector_name)
DO UPDATE SET external_account_id = EXCLUDED.external_account_id,
              livemode            = EXCLUDED.livemode,
              status              = 'ACTIVE',
              lost_at             = NULL,
              lost_reason         = NULL,
              connected_at        = EXCLUDED.connected_at,
              connected_by        = EXCLUDED.connected_by,
              updated_at          = EXCLUDED.updated_at;


-- name: OtherOrganizationOnOAuthAccount :one
-- Whether another organization holds an ACTIVE OAuth connection to the same
-- provider account in the same mode (CR-003 §4 step 6).
SELECT EXISTS (SELECT 1
               FROM organization_connector_oauth
               WHERE external_account_id = sqlc.arg(external_account_id)
                 AND livemode = sqlc.arg(livemode)
                 AND connector_name = sqlc.arg(connector_name)
                 AND status = 'ACTIVE'
                 AND organization_id <> sqlc.arg(organization_id))::bool AS taken;


-- name: DeleteOrganizationConnectorOAuth :exec
-- The record of an OAuth connection the connector's settings no longer
-- describe (CR-003 §6): a key replaced it, or the settings were deleted. The
-- Cloud edition's token store deletes it under the refresh lock, whether or
-- not Vault deletes the tokens: the record is never for a key, and a LOST one
-- left under a key would keep the organization's invoices out of the push
-- batch. Tokens left behind are forgotten at the next write or deletion of
-- the settings, record or not.
DELETE FROM organization_connector_oauth
WHERE organization_id = sqlc.arg(organization_id)
  AND connector_name = sqlc.arg(connector_name);


-- name: DeleteLostOrganizationConnectorOAuth :exec
-- The same record, only when it is LOST, for a token store that could not
-- take the refresh lock: no refresh makes a LOST record ACTIVE again, and an
-- exchange that does holds the lock, so its row, ACTIVE once it commits, is
-- left alone.
DELETE FROM organization_connector_oauth
WHERE organization_id = sqlc.arg(organization_id)
  AND connector_name = sqlc.arg(connector_name)
  AND status = 'LOST';
