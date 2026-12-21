-- name: CreateConnectorAuthorizationState :exec
-- A `state` handed out by "Connect" (CR-003 §4), stored as its SHA-256.
INSERT INTO connector_authorization_state (state_digest, organization_id, user_id, connector_name, livemode,
                                           expires_at, created_at)
VALUES (sqlc.arg(state_digest), sqlc.arg(organization_id), sqlc.arg(user_id), sqlc.arg(connector_name),
        sqlc.arg(livemode), sqlc.arg(expires_at), sqlc.arg(now));


-- name: DeleteExpiredConnectorAuthorizationStates :exec
-- Each new authorization clears the organization's expired states.
DELETE FROM connector_authorization_state
WHERE organization_id = sqlc.arg(organization_id)
  AND expires_at <= sqlc.arg(now);


-- name: LockConnectorAuthorizationState :one
-- The state an exchange presents, locked for the exchange: a second exchange
-- of the same state waits, then reads it used.
SELECT state_digest, organization_id, user_id, connector_name, livemode, expires_at, used_at
FROM connector_authorization_state
WHERE state_digest = sqlc.arg(state_digest)
FOR UPDATE;


-- name: SpendConnectorAuthorizationState :exec
UPDATE connector_authorization_state
SET used_at = sqlc.arg(now)
WHERE state_digest = sqlc.arg(state_digest)
  AND used_at IS NULL;
