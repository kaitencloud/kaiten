-- name: FeatureClock :one
-- The instant a write is dated by, read once the Feature's lock is held: now()
-- is frozen at the transaction's BEGIN, so a write that waited for the lock
-- would date itself before the write it waited for. Truncated rather than
-- cast: the ::timestamp(3) cast rounds.
SELECT date_trunc('milliseconds', clock_timestamp() AT TIME ZONE 'UTC')::timestamp(3) AS now;


-- name: CreateFeature :one
-- The membership join refuses an actor who is no longer an active member of
-- the organization: no row comes back. stage_since, created_at and updated_at
-- are the write's one instant, which the first STAGE entry carries too.
INSERT INTO feature (organization_id, slug, name, description, stage, stage_since,
                     target_stage, target_period_unit, target_period_start, tags,
                     created_at, created_by_id, updated_at, updated_by_id)
SELECT uo.organization_id,
       sqlc.arg(slug),
       sqlc.arg(name),
       sqlc.narg(description),
       sqlc.arg(stage),
       sqlc.arg(at)::timestamp,
       sqlc.narg(target_stage),
       sqlc.narg(target_period_unit),
       sqlc.narg(target_period_start),
       sqlc.arg(tags)::text[],
       sqlc.arg(at)::timestamp,
       uo.user_id,
       sqlc.arg(at)::timestamp,
       uo.user_id
FROM user_on_organization uo
WHERE uo.organization_id = sqlc.arg(organization_id)
  AND uo.user_id = sqlc.arg(user_id)
  AND uo.deleted_at IS NULL
RETURNING id;


-- name: LockFeature :one
-- Every write of a Feature, and of its history, takes this first, so one
-- Feature's writes run one after the other and its history entries draw their
-- seq in the order they are written. NO KEY UPDATE, the mode the writes'
-- UPDATEs take anyway: no key column changes, so the foreign-key checks of the
-- rows that reference the Feature are not blocked.
SELECT *
FROM feature
WHERE organization_id = sqlc.arg(organization_id)
  AND slug = sqlc.arg(slug)
FOR NO KEY UPDATE;


-- name: LockFeatureForDelete :one
-- The deletion's lock: FOR UPDATE, since the row goes. The deletion rule is
-- read after it, in a statement of its own, so it sees every history entry
-- committed while this waited.
SELECT *
FROM feature
WHERE organization_id = sqlc.arg(organization_id)
  AND slug = sqlc.arg(slug)
FOR UPDATE;


-- name: GetFeature :one
-- A Feature with its deletion rule: deletable while no STAGE entry of its
-- history has ever moved it to another stage than PLANNED. The history only
-- grows while the Feature lives, so once false it stays false. Its two authors'
-- names come along; a user is only ever soft-deleted, so both joins match.
SELECT sqlc.embed(f),
       (NOT EXISTS (SELECT 1
                    FROM feature_history h
                    WHERE h.organization_id = f.organization_id
                      AND h.feature_id = f.id
                      AND h.kind = 'STAGE'
                      AND h.to_stage <> 'PLANNED'))::boolean AS deletable,
       creator.name AS created_by_name,
       updater.name AS updated_by_name
FROM feature f
  INNER JOIN "user" creator ON creator.id = f.created_by_id
  INNER JOIN "user" updater ON updater.id = f.updated_by_id
WHERE f.organization_id = sqlc.arg(organization_id)
  AND f.slug = sqlc.arg(slug);


-- name: ListFeatures :many
-- One page of the organization's Features, newest first, with GetFeature's
-- deletion rule and authors. An empty stages list keeps every stage, ARCHIVED
-- included; tags keeps the Features carrying every one of them, and the empty
-- list is contained in every list. Fetched one row past the page.
SELECT sqlc.embed(f),
       (NOT EXISTS (SELECT 1
                    FROM feature_history h
                    WHERE h.organization_id = f.organization_id
                      AND h.feature_id = f.id
                      AND h.kind = 'STAGE'
                      AND h.to_stage <> 'PLANNED'))::boolean AS deletable,
       creator.name AS created_by_name,
       updater.name AS updated_by_name
FROM feature f
  INNER JOIN "user" creator ON creator.id = f.created_by_id
  INNER JOIN "user" updater ON updater.id = f.updated_by_id
WHERE f.organization_id = sqlc.arg(organization_id)
  AND (cardinality(sqlc.arg(stages)::text[]) = 0 OR f.stage::text = ANY (sqlc.arg(stages)::text[]))
  AND f.tags @> sqlc.arg(tags)::text[]
  AND (sqlc.narg(cursor_at)::timestamp IS NULL
    OR (f.created_at, f.id) < (sqlc.narg(cursor_at)::timestamp, sqlc.narg(cursor_id)::uuid))
ORDER BY f.created_at DESC, f.id DESC
LIMIT sqlc.narg(row_limit)::integer;


-- name: UpdateFeature :one
-- The writable members of a Feature, replaced in full. slug is immutable and
-- never set; stage and stage_since move only with SetFeatureStage, which
-- writes their history entry. The membership join refuses an actor who is no
-- longer an active member: no row comes back.
UPDATE feature f
SET name                = sqlc.arg(name),
    description         = sqlc.narg(description),
    tags                = sqlc.arg(tags)::text[],
    target_stage        = sqlc.narg(target_stage),
    target_period_unit  = sqlc.narg(target_period_unit),
    target_period_start = sqlc.narg(target_period_start),
    updated_at          = sqlc.arg(at)::timestamp,
    updated_by_id       = uo.user_id
FROM user_on_organization uo
WHERE uo.organization_id = sqlc.arg(organization_id)
  AND uo.user_id = sqlc.arg(user_id)
  AND uo.deleted_at IS NULL
  AND f.organization_id = uo.organization_id
  AND f.id = sqlc.arg(id)
RETURNING f.id;


-- name: SetFeatureStage :one
-- Moves a Feature to a stage, dated by the STAGE entry the same write
-- records: stage_since is that entry's created_at. The membership join is
-- UpdateFeature's.
UPDATE feature f
SET stage         = sqlc.arg(stage),
    stage_since   = sqlc.arg(at)::timestamp,
    updated_at    = sqlc.arg(at)::timestamp,
    updated_by_id = uo.user_id
FROM user_on_organization uo
WHERE uo.organization_id = sqlc.arg(organization_id)
  AND uo.user_id = sqlc.arg(user_id)
  AND uo.deleted_at IS NULL
  AND f.organization_id = uo.organization_id
  AND f.id = sqlc.arg(id)
RETURNING f.id;


-- name: DeleteFeature :exec
-- Its history goes with it (ON DELETE CASCADE). Only a Feature that never left
-- PLANNED is deleted: the use case decides under LockFeatureForDelete.
DELETE
FROM feature
WHERE organization_id = sqlc.arg(organization_id)
  AND id = sqlc.arg(id);


-- name: GetReleaseForStage :one
-- The Release a change of stage names, in the caller's organization. The
-- release table belongs to the releases module: this reads the three columns
-- a STAGE entry copies, and nothing else.
SELECT r.id, r.slug, r.version
FROM release r
WHERE r.organization_id = sqlc.arg(organization_id)
  AND r.slug = sqlc.arg(slug);
