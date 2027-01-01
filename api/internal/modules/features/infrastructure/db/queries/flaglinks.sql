-- name: LockFlagForLink :one
-- The flag of the organization a link names, by slug, with a KEY SHARE lock on
-- its row: a write that names a flag takes it before the Feature's lock, the
-- order the flag's deletion follows too. The feature_flags table belongs to
-- the feature flags module: this reads the four columns a link shows and a
-- history entry copies, and nothing else.
SELECT ff.id, ff.slug, ff.name, ff.type
FROM feature_flags ff
WHERE ff.organization_id = sqlc.arg(organization_id)
  AND ff.slug = sqlc.arg(slug)
FOR KEY SHARE OF ff;


-- name: GetLiveFlagLink :one
-- The live link of a flag, to whichever Feature holds it, with that Feature's
-- slug: what a link to another Feature is refused with. At most one row, the
-- partial unique index sees to it.
SELECT l.id, l.feature_id, l.role, f.slug AS feature_slug
FROM feature_flag_link l
  INNER JOIN feature f ON f.id = l.feature_id AND f.organization_id = l.organization_id
WHERE l.organization_id = sqlc.arg(organization_id)
  AND l.flag_id = sqlc.arg(flag_id)::uuid
  AND l.ended_at IS NULL;


-- name: GetLiveFlagLinkOfFeature :one
-- The live link of a Feature and a flag. No row when the pair is not linked,
-- whatever the flag is linked to otherwise.
SELECT l.id, l.role
FROM feature_flag_link l
WHERE l.organization_id = sqlc.arg(organization_id)
  AND l.feature_id = sqlc.arg(feature_id)
  AND l.flag_id = sqlc.arg(flag_id)::uuid
  AND l.ended_at IS NULL;


-- name: InsertFlagLink :one
-- Links a flag to a Feature. A flag serves one Feature at a time: when the
-- flag already has a live link, which another write committed since it was
-- read, nothing is written and no row comes back, rather than the unique
-- index's error, which would end the transaction before the use case could
-- read whose link it is. A flag deleted since it was read is the foreign
-- key's error instead.
INSERT INTO feature_flag_link (organization_id, feature_id, flag_id, role, linked_at, linked_by_id)
VALUES (sqlc.arg(organization_id),
        sqlc.arg(feature_id),
        sqlc.arg(flag_id)::uuid,
        sqlc.narg(role),
        sqlc.arg(at)::timestamp,
        sqlc.arg(user_id))
ON CONFLICT (flag_id) WHERE ended_at IS NULL DO NOTHING
RETURNING id;


-- name: SetFlagLinkRole :exec
-- Changes the role of a live link, or removes it with a NULL.
UPDATE feature_flag_link
SET role = sqlc.narg(role)
WHERE organization_id = sqlc.arg(organization_id)
  AND id = sqlc.arg(id)
  AND ended_at IS NULL;


-- name: EndFlagLink :one
-- Ends a live link by an unlink, keeping the flag's slug and name as they are
-- at that instant. The membership join records an active member as the one
-- who ended it: no row comes back otherwise.
UPDATE feature_flag_link l
SET ended_at    = sqlc.arg(at)::timestamp,
    ended_by_id = uo.user_id,
    ended_as    = 'UNLINKED',
    flag_slug   = sqlc.arg(flag_slug),
    flag_name   = sqlc.arg(flag_name)
FROM user_on_organization uo
WHERE uo.organization_id = sqlc.arg(organization_id)
  AND uo.user_id = sqlc.arg(user_id)
  AND uo.deleted_at IS NULL
  AND l.organization_id = uo.organization_id
  AND l.id = sqlc.arg(id)
  AND l.ended_at IS NULL
RETURNING l.id;


-- name: GetFlagLink :one
-- One link with both of its sources for the flag: the flag itself, whose slug,
-- name and type a live link shows, and the link's own copy of its slug and
-- name, which an ended link shows and which outlives the flag.
SELECT l.id,
       l.flag_id,
       l.role,
       l.linked_at,
       l.linked_by_id,
       l.ended_at,
       l.ended_by_id,
       l.ended_as,
       l.flag_slug                                                             AS copied_slug,
       l.flag_name                                                             AS copied_name,
       ff.slug                                                                 AS live_slug,
       ff.name                                                                 AS live_name,
       ff.type                                                                 AS live_type,
       linker.name                                                             AS linked_by_name,
       ender.name                                                              AS ended_by_name
FROM feature_flag_link l
  LEFT JOIN feature_flags ff ON ff.id = l.flag_id AND ff.organization_id = l.organization_id
  INNER JOIN "user" linker ON linker.id = l.linked_by_id
  LEFT JOIN "user" ender ON ender.id = l.ended_by_id
WHERE l.organization_id = sqlc.arg(organization_id)
  AND l.id = sqlc.arg(id);


-- name: ListFlagLinks :many
-- A Feature's links to flags, as GetFlagLink reads them: the live ones first,
-- then, when asked, the ended ones, each group newest first.
SELECT l.id,
       l.flag_id,
       l.role,
       l.linked_at,
       l.linked_by_id,
       l.ended_at,
       l.ended_by_id,
       l.ended_as,
       l.flag_slug                                                             AS copied_slug,
       l.flag_name                                                             AS copied_name,
       ff.slug                                                                 AS live_slug,
       ff.name                                                                 AS live_name,
       ff.type                                                                 AS live_type,
       linker.name                                                             AS linked_by_name,
       ender.name                                                              AS ended_by_name
FROM feature_flag_link l
  LEFT JOIN feature_flags ff ON ff.id = l.flag_id AND ff.organization_id = l.organization_id
  INNER JOIN "user" linker ON linker.id = l.linked_by_id
  LEFT JOIN "user" ender ON ender.id = l.ended_by_id
WHERE l.organization_id = sqlc.arg(organization_id)
  AND l.feature_id = sqlc.arg(feature_id)
  AND (sqlc.arg(include_ended)::boolean OR l.ended_at IS NULL)
ORDER BY (l.ended_at IS NOT NULL), l.linked_at DESC, l.id DESC;
