-- name: LockEntitlementForLink :one
-- The entitlement of the organization a link names, by slug, with a KEY SHARE
-- lock on its row: a write that names an entitlement takes it before the
-- Feature's lock, the order the entitlement's deletion follows too. The
-- entitlement table belongs to the entitlements module: this reads the columns
-- a link shows, a history entry copies and the rules of a link need (its type,
-- for the AI policy, and whether it sums others' usage), and nothing else.
SELECT e.id,
       e.slug,
       e.name,
       e.type::text                           AS type,
       (e.usage_source = 'COMBINED_USAGE')::boolean AS combined
FROM entitlement e
WHERE e.organization_id = sqlc.arg(organization_id)
  AND e.slug = sqlc.arg(slug)
FOR KEY SHARE OF e;


-- name: GetLiveEntitlementLinkOfFeature :one
-- The live link of a Feature and an entitlement. No row when the pair is not
-- linked, whatever the entitlement is linked to otherwise. At most one row,
-- the partial unique index sees to it.
SELECT l.id
FROM feature_entitlement_link l
WHERE l.organization_id = sqlc.arg(organization_id)
  AND l.feature_id = sqlc.arg(feature_id)
  AND l.entitlement_id = sqlc.arg(entitlement_id)::uuid
  AND l.ended_at IS NULL;


-- name: InsertEntitlementLink :one
-- Links an entitlement to a Feature. The caller holds the Feature's lock and
-- has found no live link of the pair, so the partial unique index has nothing
-- to refuse. An entitlement deleted since it was read is the foreign key's
-- error.
INSERT INTO feature_entitlement_link (organization_id, feature_id, entitlement_id, linked_at, linked_by_id)
VALUES (sqlc.arg(organization_id),
        sqlc.arg(feature_id),
        sqlc.arg(entitlement_id)::uuid,
        sqlc.arg(at)::timestamp,
        sqlc.arg(user_id))
RETURNING id;


-- name: EndEntitlementLink :one
-- Ends a live link by an unlink, keeping the entitlement's slug and name as
-- they are at that instant. The membership join records an active member as
-- the one who ended it: no row comes back otherwise.
UPDATE feature_entitlement_link l
SET ended_at         = sqlc.arg(at)::timestamp,
    ended_by_id      = uo.user_id,
    ended_as         = 'UNLINKED',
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


-- name: GetEntitlementLink :one
-- One link with both of its sources for the entitlement: the entitlement
-- itself, whose slug, name and type a live link shows, and the link's own copy
-- of its slug and name, which an ended link shows and which outlives the
-- entitlement.
SELECT l.id,
       l.entitlement_id,
       l.linked_at,
       l.linked_by_id,
       l.ended_at,
       l.ended_by_id,
       l.ended_as,
       l.entitlement_slug                                                      AS copied_slug,
       l.entitlement_name                                                      AS copied_name,
       e.slug                                                                  AS live_slug,
       e.name                                                                  AS live_name,
       e.type                                                                  AS live_type,
       linker.name                                                             AS linked_by_name,
       ender.name                                                              AS ended_by_name
FROM feature_entitlement_link l
  LEFT JOIN entitlement e ON e.id = l.entitlement_id AND e.organization_id = l.organization_id
  INNER JOIN "user" linker ON linker.id = l.linked_by_id
  LEFT JOIN "user" ender ON ender.id = l.ended_by_id
WHERE l.organization_id = sqlc.arg(organization_id)
  AND l.id = sqlc.arg(id);


-- name: ListEntitlementLinks :many
-- A Feature's links to entitlements, as GetEntitlementLink reads them: the live
-- ones first, then, when asked, the ended ones, each group newest first.
SELECT l.id,
       l.entitlement_id,
       l.linked_at,
       l.linked_by_id,
       l.ended_at,
       l.ended_by_id,
       l.ended_as,
       l.entitlement_slug                                                      AS copied_slug,
       l.entitlement_name                                                      AS copied_name,
       e.slug                                                                  AS live_slug,
       e.name                                                                  AS live_name,
       e.type                                                                  AS live_type,
       linker.name                                                             AS linked_by_name,
       ender.name                                                              AS ended_by_name
FROM feature_entitlement_link l
  LEFT JOIN entitlement e ON e.id = l.entitlement_id AND e.organization_id = l.organization_id
  INNER JOIN "user" linker ON linker.id = l.linked_by_id
  LEFT JOIN "user" ender ON ender.id = l.ended_by_id
WHERE l.organization_id = sqlc.arg(organization_id)
  AND l.feature_id = sqlc.arg(feature_id)
  AND (sqlc.arg(include_ended)::boolean OR l.ended_at IS NULL)
ORDER BY (l.ended_at IS NOT NULL), l.linked_at DESC, l.id DESC;
