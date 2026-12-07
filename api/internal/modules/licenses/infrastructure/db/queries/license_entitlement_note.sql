-- name: GetLicenseEntitlementNotesByLicenseIDs :many
-- The notes of every version a batch names, in one statement: the REST read
-- passes one version, the GraphQL License.entitlementNotes loader a page of
-- them. Ordered by version, then by entitlement slug, so each version's list
-- comes back in a stable order. hide_ai leaves out the notes on AI credit
-- entitlements while AI is off for the organization, as the grants are.
SELECT n.license_id,
       e.slug         AS entitlement_slug,
       e.type         AS entitlement_type,
       n.note,
       n.to_decide,
       n.created_by_id,
       creator.name   AS created_by_name,
       n.created_at,
       n.updated_by_id,
       updater.name   AS updated_by_name,
       n.updated_at
FROM license_entitlement_note n
       JOIN entitlement e ON e.id = n.entitlement_id AND e.organization_id = n.organization_id
       INNER JOIN "user" creator ON creator.id = n.created_by_id
       INNER JOIN "user" updater ON updater.id = n.updated_by_id
WHERE n.organization_id = sqlc.arg(organization_id)
  AND n.license_id = ANY (sqlc.arg(license_ids)::uuid[])
  AND (NOT sqlc.arg(hide_ai)::boolean OR e.type <> 'NUMBER_AI_CREDIT')
ORDER BY n.license_id, e.slug;


-- name: LockLicenseForNotesBySlug :one
-- The version a write of notes is about, under the lock a lifecycle
-- transition takes (FOR NO KEY UPDATE): a publication waits for the write and
-- then reads the marks it left, and a write waits for a publication and then
-- reads the state it left. A new grant takes the row FOR SHARE, so a mark and
-- a grant on one cell cannot both be written at once.
SELECT l.id, l.lifecycle_state
FROM license l
WHERE l.organization_id = sqlc.arg(organization_id)
  AND l.slug = sqlc.arg(slug)
FOR NO KEY UPDATE;


-- name: LockLicenseForGrantBySlug :many
-- Taken by a new grant before anything else, so that it serializes with a
-- write of notes on the same version (see LockLicenseForNotesBySlug) and
-- clears a mark that write cannot then put back. FOR SHARE: two grants on one
-- version do not wait for each other. :many so that an unknown slug is no
-- error here: the grant's own lookup reports it.
SELECT l.id
FROM license l
WHERE l.organization_id = sqlc.arg(organization_id)
  AND l.slug = sqlc.arg(slug)
FOR SHARE;


-- name: GetGrantedEntitlementIDsForLicense :many
-- Which of these entitlements the version grants: a cell with a grant is
-- decided, and cannot be marked to decide.
SELECT le.entitlement_id
FROM license_entitlement le
WHERE le.organization_id = sqlc.arg(organization_id)
  AND le.license_id = sqlc.arg(license_id)
  AND le.entitlement_id = ANY (sqlc.arg(entitlement_ids)::uuid[]);


-- name: UpsertLicenseEntitlementNote :exec
-- Replaces the note of one cell. A row sent again unchanged is not touched,
-- so who wrote it and when stay those of the last real change, and a save the
-- console runs again after a failure changes nothing it already wrote.
INSERT INTO license_entitlement_note (organization_id, license_id, entitlement_id, note, to_decide,
                                      created_by_id, updated_by_id)
VALUES (sqlc.arg(organization_id), sqlc.arg(license_id), sqlc.arg(entitlement_id), sqlc.arg(note),
        sqlc.arg(to_decide), sqlc.arg(user_id), sqlc.arg(user_id))
ON CONFLICT (license_id, entitlement_id) DO UPDATE
  SET note          = EXCLUDED.note,
      to_decide     = EXCLUDED.to_decide,
      updated_by_id = EXCLUDED.updated_by_id,
      updated_at    = now()
WHERE (license_entitlement_note.note, license_entitlement_note.to_decide)
        IS DISTINCT FROM (EXCLUDED.note, EXCLUDED.to_decide);


-- name: DeleteLicenseEntitlementNote :exec
-- An entry with no text and not to decide: the cell has no note any more.
DELETE
FROM license_entitlement_note n
WHERE n.organization_id = sqlc.arg(organization_id)
  AND n.license_id = sqlc.arg(license_id)
  AND n.entitlement_id = sqlc.arg(entitlement_id);


-- name: DeleteEmptyLicenseEntitlementNoteToDecide :exec
-- A new grant decides its cell. A note that was only a mark has nothing left
-- and goes; one with a text keeps it (ClearLicenseEntitlementToDecide).
DELETE
FROM license_entitlement_note n
WHERE n.organization_id = sqlc.arg(organization_id)
  AND n.license_id = sqlc.arg(license_id)
  AND n.entitlement_id = sqlc.arg(entitlement_id)
  AND n.to_decide
  AND n.note = '';


-- name: ClearLicenseEntitlementToDecide :exec
-- A new grant decides its cell: the mark is cleared and the text kept, in the
-- grant's transaction.
UPDATE license_entitlement_note n
SET to_decide     = FALSE,
    updated_by_id = sqlc.arg(user_id),
    updated_at    = now()
WHERE n.organization_id = sqlc.arg(organization_id)
  AND n.license_id = sqlc.arg(license_id)
  AND n.entitlement_id = sqlc.arg(entitlement_id)
  AND n.to_decide;


-- name: GetEntitlementsToDecideForLicense :many
-- The entitlements still to decide on a version, which hold its publication.
-- Every one of them, whatever the AI policy hides: the guard is the server's.
-- While AI is off, a version with a mark on an AI credit entitlement never gets
-- here: LicenseHasAIMarkToDecide finds that mark first, and the publication is
-- refused as AI.
SELECT e.slug
FROM license_entitlement_note n
       JOIN license l ON l.id = n.license_id AND l.organization_id = n.organization_id
       JOIN entitlement e ON e.id = n.entitlement_id AND e.organization_id = n.organization_id
WHERE n.organization_id = sqlc.arg(organization_id)
  AND l.slug = sqlc.arg(license_slug)
  AND n.to_decide
ORDER BY e.slug;

-- name: LicenseHasAIMarkToDecide :one
-- Whether a version has a cell of an AI credit entitlement marked to decide.
-- Only the publication asks it: while AI is off such a mark is hidden and
-- cannot be written, so the publication is refused as AI rather than held by a
-- mark nobody can see. A mark is authoring metadata, not AI involvement of the
-- version: LicenseHasAI, which admits what an instance may do with the
-- version, and deleting it, never counts it.
SELECT EXISTS (
  SELECT 1
  FROM license_entitlement_note n
         JOIN license l ON l.id = n.license_id AND l.organization_id = n.organization_id
         JOIN entitlement e ON e.id = n.entitlement_id AND e.organization_id = n.organization_id
  WHERE n.organization_id = sqlc.arg(organization_id)
    AND l.slug = sqlc.arg(license_slug)
    AND n.to_decide
    AND e.type = 'NUMBER_AI_CREDIT'
)::boolean;
