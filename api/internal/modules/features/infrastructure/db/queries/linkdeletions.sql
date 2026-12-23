-- name: ListLiveFlagLinksOfFlag :many
-- The live link of a flag, to whichever Feature holds it, as a list: a flag
-- serves one Feature at a time, so it has at most one row, and what reads it
-- does not rely on that. Ordered by Feature, the order the Features are
-- locked in.
SELECT l.id, l.feature_id, l.role
FROM feature_flag_link l
WHERE l.organization_id = sqlc.arg(organization_id)
  AND l.flag_id = sqlc.arg(flag_id)::uuid
  AND l.ended_at IS NULL
ORDER BY l.feature_id;


-- name: ListLiveEntitlementLinksOfEntitlement :many
-- The live links of an entitlement, one per Feature it is linked to, ordered by
-- Feature, the order the Features are locked in.
SELECT l.id, l.feature_id
FROM feature_entitlement_link l
WHERE l.organization_id = sqlc.arg(organization_id)
  AND l.entitlement_id = sqlc.arg(entitlement_id)::uuid
  AND l.ended_at IS NULL
ORDER BY l.feature_id;


-- name: ListFeaturesNamingRelease :many
-- Every Feature with an entry naming a Release, live or ended, ordered by
-- Feature, the order the Features are locked in. The ended entries count: the
-- Release's deletion empties their release_id, and the deletion of a Feature
-- deletes those same rows, so the Release's deletion locks their Features too.
SELECT DISTINCT l.feature_id
FROM feature_release_link l
WHERE l.organization_id = sqlc.arg(organization_id)
  AND l.release_id = sqlc.arg(release_id)::uuid
ORDER BY l.feature_id;


-- name: ListLiveReleaseLinksOfRelease :many
-- The live entries naming a Release, one per Feature it is named for, ordered
-- by Feature.
SELECT l.id, l.feature_id
FROM feature_release_link l
WHERE l.organization_id = sqlc.arg(organization_id)
  AND l.release_id = sqlc.arg(release_id)::uuid
  AND l.ended_at IS NULL
ORDER BY l.feature_id;


-- name: LockFeatureByID :one
-- A Feature locked for a write that keeps it, as LockFeature does, found by
-- its id: the deletion of a flag, of an entitlement or of a Release knows by id
-- the Features that point at it. No row when the Feature has been deleted
-- meanwhile.
SELECT f.id, f.slug
FROM feature f
WHERE f.organization_id = sqlc.arg(organization_id)
  AND f.id = sqlc.arg(id)
FOR NO KEY UPDATE;


-- name: GetFlagToEnd :one
-- The flag whose links a deletion ends, with the slug and the name the links
-- and their history entries copy. A plain read: the deletion already holds
-- the flag's row. The feature_flags table belongs to the feature flags module:
-- this reads the three columns a link keeps, and nothing else.
SELECT ff.id, ff.slug, ff.name
FROM feature_flags ff
WHERE ff.organization_id = sqlc.arg(organization_id)
  AND ff.id = sqlc.arg(id);


-- name: GetEntitlementToEnd :one
-- The entitlement whose links a deletion ends, with the slug and the name the
-- links and their history entries copy. A plain read: the deletion already
-- holds the entitlement's row. The entitlement table belongs to the
-- entitlements module: this reads the three columns a link keeps, and nothing
-- else.
SELECT e.id, e.slug, e.name
FROM entitlement e
WHERE e.organization_id = sqlc.arg(organization_id)
  AND e.id = sqlc.arg(id);


-- name: GetReleaseToEnd :one
-- The Release whose entries a deletion ends, with the slug and the version the
-- entries and their history copy. A plain read: the deletion already holds the
-- Release's row. The release table belongs to the releases module: this reads
-- the three columns an entry keeps, and nothing else.
SELECT r.id, r.slug, r.version
FROM release r
WHERE r.organization_id = sqlc.arg(organization_id)
  AND r.id = sqlc.arg(id);


-- name: EndFlagLinkAsDeleted :one
-- Ends a live link because its flag is being deleted, keeping the flag's slug
-- and name as they are at that instant. The membership join records an active
-- member as the one who ended it: no row comes back otherwise.
UPDATE feature_flag_link l
SET ended_at    = sqlc.arg(at)::timestamp,
    ended_by_id = uo.user_id,
    ended_as    = 'DELETED',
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


-- name: EndEntitlementLinkAsDeleted :one
-- Ends a live link because its entitlement is being deleted, keeping the
-- entitlement's slug and name as they are at that instant. The membership join
-- records an active member as the one who ended it: no row comes back
-- otherwise.
UPDATE feature_entitlement_link l
SET ended_at         = sqlc.arg(at)::timestamp,
    ended_by_id      = uo.user_id,
    ended_as         = 'DELETED',
    entitlement_slug = sqlc.arg(entitlement_slug),
    entitlement_name = sqlc.arg(entitlement_name)
FROM user_on_organization uo
WHERE uo.organization_id = sqlc.arg(organization_id)
  AND uo.user_id = sqlc.arg(user_id)
  AND uo.deleted_at IS NULL
  AND l.organization_id = uo.organization_id
  AND l.id = sqlc.arg(id)
  AND l.ended_at IS NULL
RETURNING l.id;


-- name: EndReleaseLinkAsDeleted :one
-- Ends a live entry because its Release is being deleted, keeping the
-- Release's slug and version. The membership join records an active member as
-- the one who ended it: no row comes back otherwise.
UPDATE feature_release_link l
SET ended_at        = sqlc.arg(at)::timestamp,
    ended_by_id     = uo.user_id,
    ended_as        = 'DELETED',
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
