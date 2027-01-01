-- name: LockReleaseForLink :one
-- The Release of the organization a write names, by slug, with a KEY SHARE
-- lock on its row: every write that names a Release, a change of stage
-- included, takes it before the Feature's lock, because the Release's deletion
-- takes the Release first and the Features that name it after. The Release
-- stays until the write is over: KEY SHARE holds back a deletion and nothing
-- else. The release table belongs to the releases module: this reads the three
-- columns a link shows and a history entry copies, and nothing else.
SELECT r.id, r.slug, r.version
FROM release r
WHERE r.organization_id = sqlc.arg(organization_id)
  AND r.slug = sqlc.arg(slug)
FOR KEY SHARE OF r;


-- name: GetLiveReleaseLinkOfFeature :one
-- The live link of a Feature and a Release. No row when the Release is not
-- named for the Feature. At most one row, the partial unique index sees to it.
SELECT l.id
FROM feature_release_link l
WHERE l.organization_id = sqlc.arg(organization_id)
  AND l.feature_id = sqlc.arg(feature_id)
  AND l.release_id = sqlc.arg(release_id)::uuid
  AND l.ended_at IS NULL;


-- name: InsertReleaseLink :one
-- Names a Release as carrying a Feature. The caller holds the Feature's lock
-- and has found no live link of the pair, so the partial unique index has
-- nothing to refuse. A Release deleted since it was read is the foreign key's
-- error.
INSERT INTO feature_release_link (organization_id, feature_id, release_id, linked_at, linked_by_id)
VALUES (sqlc.arg(organization_id),
        sqlc.arg(feature_id),
        sqlc.arg(release_id)::uuid,
        sqlc.arg(at)::timestamp,
        sqlc.arg(user_id))
RETURNING id;


-- name: EndReleaseLink :one
-- Ends a live link by an unlink, keeping the Release's slug and version. The
-- membership join records an active member as the one who ended it: no row
-- comes back otherwise.
UPDATE feature_release_link l
SET ended_at        = sqlc.arg(at)::timestamp,
    ended_by_id     = uo.user_id,
    ended_as        = 'UNLINKED',
    release_slug    = sqlc.arg(release_slug),
    release_version = sqlc.arg(release_version)
FROM user_on_organization uo
WHERE uo.organization_id = sqlc.arg(organization_id)
  AND uo.user_id = sqlc.arg(user_id)
  AND uo.deleted_at IS NULL
  AND l.organization_id = uo.organization_id
  AND l.id = sqlc.arg(id)
  AND l.ended_at IS NULL
RETURNING l.id;


-- name: GetReleaseLink :one
-- One link with both of its sources for the Release: the Release itself, whose
-- slug and version a live link shows, and the link's own copy of them, which an
-- ended link shows and which outlives the Release.
SELECT l.id,
       l.release_id,
       l.linked_at,
       l.linked_by_id,
       l.ended_at,
       l.ended_by_id,
       l.ended_as,
       l.release_slug                                                          AS copied_slug,
       l.release_version                                                       AS copied_version,
       r.slug                                                                  AS live_slug,
       r.version                                                               AS live_version,
       linker.name                                                             AS linked_by_name,
       ender.name                                                              AS ended_by_name
FROM feature_release_link l
  LEFT JOIN release r ON r.id = l.release_id AND r.organization_id = l.organization_id
  INNER JOIN "user" linker ON linker.id = l.linked_by_id
  LEFT JOIN "user" ender ON ender.id = l.ended_by_id
WHERE l.organization_id = sqlc.arg(organization_id)
  AND l.id = sqlc.arg(id);


-- name: ListReleaseLinks :many
-- A Feature's links to Releases, as GetReleaseLink reads them: the live ones
-- first, then, when asked, the ended ones, each group by when the Release was
-- named, newest first.
SELECT l.id,
       l.release_id,
       l.linked_at,
       l.linked_by_id,
       l.ended_at,
       l.ended_by_id,
       l.ended_as,
       l.release_slug                                                          AS copied_slug,
       l.release_version                                                       AS copied_version,
       r.slug                                                                  AS live_slug,
       r.version                                                               AS live_version,
       linker.name                                                             AS linked_by_name,
       ender.name                                                              AS ended_by_name
FROM feature_release_link l
  LEFT JOIN release r ON r.id = l.release_id AND r.organization_id = l.organization_id
  INNER JOIN "user" linker ON linker.id = l.linked_by_id
  LEFT JOIN "user" ender ON ender.id = l.ended_by_id
WHERE l.organization_id = sqlc.arg(organization_id)
  AND l.feature_id = sqlc.arg(feature_id)
  AND (sqlc.arg(include_ended)::boolean OR l.ended_at IS NULL)
ORDER BY (l.ended_at IS NOT NULL), l.linked_at DESC, l.id DESC;
