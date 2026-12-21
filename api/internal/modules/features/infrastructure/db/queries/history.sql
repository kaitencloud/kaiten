-- name: InsertFeatureHistory :one
-- Append-only: the one statement that writes feature_history, and no query
-- updates or deletes it. Every caller holds the Feature's row lock, or at
-- creation the only reference to it, so the identity draws one Feature's seq
-- in the order its entries are written. The membership join records an
-- active member as the actor: no row comes back otherwise.
INSERT INTO feature_history (organization_id, feature_id, kind, from_stage, to_stage,
                             release_id, release_slug, release_version,
                             from_target_stage, from_target_period_unit, from_target_period_start,
                             to_target_stage, to_target_period_unit, to_target_period_start,
                             link_action, flag_id, flag_slug, flag_name, flag_role, from_flag_role,
                             entitlement_id, entitlement_slug, entitlement_name,
                             note, created_at, created_by_id)
SELECT uo.organization_id,
       sqlc.arg(feature_id),
       sqlc.arg(kind),
       sqlc.narg(from_stage),
       sqlc.narg(to_stage),
       sqlc.narg(release_id),
       sqlc.narg(release_slug),
       sqlc.narg(release_version),
       sqlc.narg(from_target_stage),
       sqlc.narg(from_target_period_unit),
       sqlc.narg(from_target_period_start),
       sqlc.narg(to_target_stage),
       sqlc.narg(to_target_period_unit),
       sqlc.narg(to_target_period_start),
       sqlc.narg(link_action),
       sqlc.narg(flag_id),
       sqlc.narg(flag_slug),
       sqlc.narg(flag_name),
       sqlc.narg(flag_role),
       sqlc.narg(from_flag_role),
       sqlc.narg(entitlement_id),
       sqlc.narg(entitlement_slug),
       sqlc.narg(entitlement_name),
       sqlc.narg(note),
       sqlc.arg(at)::timestamp,
       uo.user_id
FROM user_on_organization uo
WHERE uo.organization_id = sqlc.arg(organization_id)
  AND uo.user_id = sqlc.arg(user_id)
  AND uo.deleted_at IS NULL
RETURNING id;


-- name: GetFeatureHistoryEntry :one
-- One entry, as ListFeatureHistory reads it: the actor's name, and the
-- Release from the entry's own copy.
SELECT sqlc.embed(h), creator.name AS created_by_name
FROM feature_history h
  INNER JOIN "user" creator ON creator.id = h.created_by_id
WHERE h.organization_id = sqlc.arg(organization_id)
  AND h.id = sqlc.arg(id);


-- name: FeatureHistorySeq :one
-- Where a page of ListFeatureHistory resumes: the seq of the entry a cursor
-- names, found only in the history of the Feature being listed. The cursor
-- carries the entry's id rather than its seq, which is drawn table-wide and
-- would show the gaps other organizations' writes leave. No row comes back
-- for an entry of another Feature or another organization.
SELECT h.seq
FROM feature_history h
WHERE h.organization_id = sqlc.arg(organization_id)
  AND h.feature_id = sqlc.arg(feature_id)
  AND h.id = sqlc.arg(id);


-- name: ListFeatureHistory :many
-- One page of a Feature's history, newest first by seq, the recording order,
-- after cursor_seq when it is set: FeatureHistorySeq resolves it from the
-- cursor. The Release comes from the entry's own copy, which outlives it.
-- Fetched one row past the page.
SELECT sqlc.embed(h), creator.name AS created_by_name
FROM feature_history h
  INNER JOIN "user" creator ON creator.id = h.created_by_id
WHERE h.organization_id = sqlc.arg(organization_id)
  AND h.feature_id = sqlc.arg(feature_id)
  AND (sqlc.narg(cursor_seq)::bigint IS NULL OR h.seq < sqlc.narg(cursor_seq)::bigint)
ORDER BY h.seq DESC
LIMIT sqlc.arg(row_limit)::integer;


-- name: FeatureNamedRelease :one
-- Whether a STAGE entry of the Feature names the Release it came with: what
-- the GA warning reads, under the Feature's lock and before the change it
-- warns about is written. The copy counts, so a Release deleted since still
-- does.
SELECT EXISTS (SELECT 1
               FROM feature_history h
               WHERE h.organization_id = sqlc.arg(organization_id)
                 AND h.feature_id = sqlc.arg(feature_id)
                 AND h.kind = 'STAGE'
                 AND h.release_slug IS NOT NULL)::boolean AS named;
