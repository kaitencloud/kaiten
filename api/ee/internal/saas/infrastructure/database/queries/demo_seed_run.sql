-- name: GetLatestDemoSeedRun :one
SELECT external_organization_id, status, entities
FROM demo_seed_run
WHERE external_organization_id = sqlc.arg(external_organization_id);

-- name: ClaimDemoSeedRun :execrows
-- Atomically starts a new run for external_organization_id, unless one is
-- already 'running' and its started_at is within stale_before (not yet
-- considered abandoned). RowsAffected() == 0 means the caller should treat
-- this as ErrAlreadyRunning.
INSERT INTO demo_seed_run (external_organization_id, status, started_at, finished_at)
VALUES (sqlc.arg(external_organization_id), 'running', now(), NULL)
ON CONFLICT (external_organization_id) DO UPDATE
SET status = 'running', started_at = now(), finished_at = NULL
WHERE demo_seed_run.status != 'running'
   OR demo_seed_run.started_at < sqlc.arg(stale_before);

-- name: FinishDemoSeedRunSeeded :exec
UPDATE demo_seed_run
SET status = 'succeeded', finished_at = now(),
    entities = sqlc.arg(entities)
WHERE external_organization_id = sqlc.arg(external_organization_id);

-- name: FinishDemoSeedRunReset :exec
UPDATE demo_seed_run
SET status = 'succeeded', finished_at = now(),
    entities = NULL
WHERE external_organization_id = sqlc.arg(external_organization_id);

-- name: FinishDemoSeedRunFailed :exec
UPDATE demo_seed_run
SET status = 'failed', finished_at = now()
WHERE external_organization_id = sqlc.arg(external_organization_id);
