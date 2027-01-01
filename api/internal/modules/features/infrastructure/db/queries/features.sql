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
-- The lock of a write that keeps the Feature, taken before any write to its
-- rows, so one Feature's writes run one after the other and its history entries
-- draw their seq in the order they are written. A write that names a feature
-- flag, an entitlement or a Release locks that first and the Feature after it,
-- the order the deletion of each follows too. NO KEY UPDATE, the mode the
-- writes' UPDATEs take anyway: no key column changes, so the foreign-key checks
-- of the rows that reference the Feature are not blocked.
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
-- list is contained in every list. flag_slug, entitlement_slug and
-- release_slug keep the Features that have a live link to the flag, to the
-- entitlement, and to the Release, of that slug in the organization: an unknown
-- slug matches no Feature, and an ended link matches none. Each is read through
-- the object's own row, so a renamed object is found by its new slug. Fetched
-- one row past the page.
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
  AND (sqlc.narg(flag_slug)::text IS NULL OR EXISTS (SELECT 1
                                                     FROM feature_flag_link fl
                                                       INNER JOIN feature_flags ff
                                                         ON ff.id = fl.flag_id AND ff.organization_id = fl.organization_id
                                                     WHERE fl.organization_id = f.organization_id
                                                       AND fl.feature_id = f.id
                                                       AND fl.ended_at IS NULL
                                                       AND ff.slug = sqlc.narg(flag_slug)::text))
  AND (sqlc.narg(entitlement_slug)::text IS NULL OR EXISTS (SELECT 1
                                                            FROM feature_entitlement_link el
                                                              INNER JOIN entitlement en
                                                                ON en.id = el.entitlement_id AND en.organization_id = el.organization_id
                                                            WHERE el.organization_id = f.organization_id
                                                              AND el.feature_id = f.id
                                                              AND el.ended_at IS NULL
                                                              AND en.slug = sqlc.narg(entitlement_slug)::text))
  AND (sqlc.narg(release_slug)::text IS NULL OR EXISTS (SELECT 1
                                                        FROM feature_release_link rl
                                                          INNER JOIN release r
                                                            ON r.id = rl.release_id AND r.organization_id = rl.organization_id
                                                        WHERE rl.organization_id = f.organization_id
                                                          AND rl.feature_id = f.id
                                                          AND rl.ended_at IS NULL
                                                          AND r.slug = sqlc.narg(release_slug)::text))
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


-- name: CountInstancesGrantedLinkedEntitlements :one
-- The definition of "granted" for a Feature's linked entitlements: how many
-- Instances of the organization are granted at least one entitlement the
-- Feature has a live link to, each counted once.
--
-- Granted is read from instance_effective_entitlement, where the licence, the
-- add-ons, the voucher boosts and the entitlement exceptions are already
-- combined, and never from license_entitlement. A row exists for the Instance
-- and the entitlement when the licence, an attached add-on or an exception in
-- force grants it; a voucher boost alone gives none. The row then counts when:
--   - a BOOLEAN is true;
--   - a NUMBER, AI credits included, leaves something to use: unlimited (-1),
--     a limit above zero, or a limit of zero with an overage allowed (an
--     overage percent other than 0, which is the hard limit);
--   - a CONFIG is present.
-- Usage, the licence's state and term, the subscription and the Instance's
-- status are not read: an Instance on an archived or a draft licence counts.
-- Every cast sits in a CASE on the value's type, since SQL does not promise to
-- skip a cast the other branch makes impossible.
--
-- The Instances are walked once. For each of them, the view is asked for one
-- linked entitlement at a time, until one is granted. Beyond three links it is
-- asked for all of them at once instead: one at a time, the time would grow
-- with the links for an Instance granted none. Four things in the statement
-- keep the walk cheap, and none of them changes the count:
--   - OFFSET 0 closes the look-up of one entitlement. Without it the planner
--     opens the view into the join, and works out every entitlement of an
--     Instance before it keeps the one asked for.
--   - IS TRUE keeps an index from being used for the condition on several
--     entitlements. With an index, the planner can start from the linked
--     entitlements, and then works out what the Instance has once for each.
--   - MATERIALIZED says that the links are read once. PostgreSQL does so by
--     itself while they are named more than once; folded in where they are
--     named, they would be read again for each Instance.
--   - The Instances' ids are given as an array, whose length the planner does
--     not know and takes to be short. Taken from the table instead, those of a
--     large organization make the statement look so costly that PostgreSQL
--     compiles it before it runs it (its jit setting, on by default), which can
--     take longer than running it.
-- The instance table belongs to the instances module: this reads the ids of the
-- organization's Instances, and nothing else.
WITH linked AS MATERIALIZED (
  SELECT l.entitlement_id
  FROM feature_entitlement_link l
  WHERE l.organization_id = sqlc.arg(organization_id)
    AND l.feature_id = sqlc.arg(feature_id)
    AND l.ended_at IS NULL
)
SELECT count(*)::integer AS instances
FROM unnest(ARRAY(SELECT i.id
                  FROM instance i
                  WHERE i.organization_id = sqlc.arg(organization_id))) AS walked (instance_id)
WHERE EXISTS (
  SELECT 1
  FROM (
      SELECT one.entitlement_type, one.value, one.limit_cap_exceeded_overage_percent
      FROM linked
        CROSS JOIN LATERAL (
          SELECT effective.entitlement_type, effective.value, effective.limit_cap_exceeded_overage_percent
          FROM instance_effective_entitlement effective
          WHERE effective.organization_id = sqlc.arg(organization_id)
            AND effective.instance_id = walked.instance_id
            AND effective.entitlement_id = linked.entitlement_id
          OFFSET 0
        ) AS one
      WHERE (SELECT count(*) FROM linked) <= 3
      UNION ALL
      SELECT effective.entitlement_type, effective.value, effective.limit_cap_exceeded_overage_percent
      FROM instance_effective_entitlement effective
      WHERE (SELECT count(*) FROM linked) > 3
        AND effective.organization_id = sqlc.arg(organization_id)
        AND effective.instance_id = walked.instance_id
        AND (effective.entitlement_id = ANY (ARRAY(SELECT linked.entitlement_id FROM linked))) IS TRUE
    ) AS iee
  WHERE
      CASE
        WHEN iee.entitlement_type = 'BOOLEAN' THEN
          COALESCE(CASE WHEN iee.value->>'type' = 'boolean' THEN (iee.value->>'value')::boolean END, FALSE)
        WHEN iee.entitlement_type IN ('NUMBER', 'NUMBER_AI_CREDIT') THEN
          COALESCE(CASE WHEN iee.value->>'type' = 'number'
                        THEN (iee.value->>'value')::numeric = -1
                          OR (iee.value->>'value')::numeric > 0
                          OR ((iee.value->>'value')::numeric = 0
                              AND COALESCE(iee.limit_cap_exceeded_overage_percent, 0) <> 0)
                   END, FALSE)
        ELSE iee.value IS NOT NULL
      END);


-- name: FeatureHasLiveReleaseLink :one
-- Whether a Release is named as carrying the Feature by an entry that has not
-- ended: the other thing the GA warning reads, under the Feature's lock and
-- before the change it warns about is written.
SELECT EXISTS (SELECT 1
               FROM feature_release_link l
               WHERE l.organization_id = sqlc.arg(organization_id)
                 AND l.feature_id = sqlc.arg(feature_id)
                 AND l.ended_at IS NULL)::boolean AS named;


-- name: ListCarryingZones :many
-- The organization's deployment zones whose current Release is named as
-- carrying the Feature, by name then id. The current Release of a zone is the
-- newest row of its deployment log, and the lateral picks it before it is
-- compared with the Feature's entries: compared inside, a zone that has since
-- moved on would still match. The read starts from the organization's own
-- zones: only they are counted and named. A zone has one current Release, and a
-- Release at most one live entry for a Feature, so each zone comes once. The
-- deployment tables belong to the deploymentzones module: this reads the two
-- columns a warning shows and the order of the log, and nothing else.
SELECT dz.slug, dz.name
FROM deployment_zone dz
  INNER JOIN LATERAL (
    SELECT d.release_id
    FROM deployment d
    WHERE d.organization_id = dz.organization_id
      AND d.deployment_zone_id = dz.id
    ORDER BY d.created_at DESC, d.seq DESC
    LIMIT 1
  ) AS current_deployment ON TRUE
  INNER JOIN feature_release_link l ON l.release_id = current_deployment.release_id
WHERE dz.organization_id = sqlc.arg(organization_id)
  AND l.organization_id = sqlc.arg(organization_id)
  AND l.feature_id = sqlc.arg(feature_id)
  AND l.ended_at IS NULL
ORDER BY dz.name, dz.id;
