-- One row per organization. While status is 'running', started_at is the date
-- the run last renewed its lease, and entities->'Run'->>'Owner' names the run
-- that holds it: every write below but the claim is for that run only, so one
-- whose lease was taken over changes nothing. entities is written by rundb,
-- which describes it.

-- name: GetLatestDemoSeedRun :one
-- expired tells a 'running' row nobody renews any more: its process is gone.
SELECT external_organization_id, status, entities,
       (status = 'running' AND started_at < now() - make_interval(secs => sqlc.arg(lease_seconds)::double precision))::boolean AS expired
FROM demo_seed_run
WHERE external_organization_id = sqlc.arg(external_organization_id);

-- name: ClaimDemoSeedRun :one
-- Atomically starts a new run for external_organization_id and answers what is
-- recorded for it, unless another run holds a live lease or, with
-- refuse_complete, the organization holds a complete dataset. No row means
-- refused. claim carries no list of entities, so the recorded one stays.
INSERT INTO demo_seed_run (external_organization_id, status, started_at, finished_at, entities)
VALUES (sqlc.arg(external_organization_id), 'running', now(), NULL, sqlc.arg(claim)::jsonb)
ON CONFLICT (external_organization_id) DO UPDATE
SET status = 'running', started_at = now(), finished_at = NULL,
    entities = COALESCE(demo_seed_run.entities, '{}'::jsonb) || excluded.entities
WHERE (demo_seed_run.status != 'running'
       OR demo_seed_run.started_at < now() - make_interval(secs => sqlc.arg(lease_seconds)::double precision))
  AND (NOT sqlc.arg(refuse_complete)::boolean
       OR demo_seed_run.entities IS NULL
       OR demo_seed_run.entities->>'Incomplete' = 'true')
RETURNING entities;

-- name: RenewDemoSeedRun :execrows
UPDATE demo_seed_run
SET started_at = now()
WHERE external_organization_id = sqlc.arg(external_organization_id)
  AND status = 'running' AND entities->'Run'->>'Owner' = sqlc.arg(owner)::text;

-- name: RecordDemoSeedRunEntities :execrows
UPDATE demo_seed_run
SET entities = sqlc.arg(entities)::jsonb, started_at = now()
WHERE external_organization_id = sqlc.arg(external_organization_id)
  AND status = 'running' AND entities->'Run'->>'Owner' = sqlc.arg(owner)::text;

-- name: FinishDemoSeedRun :execrows
UPDATE demo_seed_run
SET status = sqlc.arg(status), finished_at = now(), entities = sqlc.narg(entities)::jsonb
WHERE external_organization_id = sqlc.arg(external_organization_id)
  AND status = 'running' AND entities->'Run'->>'Owner' = sqlc.arg(owner)::text;

-- name: CheckDemoSeedRun :one
-- Takes the turn to check that what is recorded still exists, and answers it:
-- one caller per period, whatever how many read the status at once. No row
-- means that nothing is recorded, that a run is in progress, or that the last
-- check is recent. checked_at names this check in WithdrawDemoSeedRun, and
-- every run drops it.
UPDATE demo_seed_run
SET entities = entities || jsonb_build_object('CheckedAt', sqlc.arg(checked_at)::text)
WHERE external_organization_id = sqlc.arg(external_organization_id)
  AND entities IS NOT NULL
  AND (status != 'running' OR started_at < now() - make_interval(secs => sqlc.arg(lease_seconds)::double precision))
  AND (entities->>'CheckedAt' IS NULL
       OR (entities->>'CheckedAt')::timestamptz < now() - make_interval(secs => sqlc.arg(every_seconds)::double precision))
RETURNING status, entities;

-- name: WithdrawDemoSeedRun :execrows
-- Starts the run that follows a check which found something missing, unless
-- anything has run since that check. claim is as in ClaimDemoSeedRun.
UPDATE demo_seed_run
SET status = 'running', started_at = now(), finished_at = NULL, entities = entities || sqlc.arg(claim)::jsonb
WHERE external_organization_id = sqlc.arg(external_organization_id)
  AND (status != 'running' OR started_at < now() - make_interval(secs => sqlc.arg(lease_seconds)::double precision))
  AND entities->>'CheckedAt' = sqlc.arg(checked_at)::text;
