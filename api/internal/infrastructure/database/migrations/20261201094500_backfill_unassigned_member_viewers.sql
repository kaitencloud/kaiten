-- +goose Up
-- Repair memberships JIT created without a policy. Never replace an explicit
-- policy (including an empty or disabled one). Only initialized organizations
-- can be backfilled: inserting a policy would seal a pending admin election.
INSERT INTO user_organization_authorization (organization_id, user_id, roles)
SELECT o.id, u.id, ARRAY['viewer']::text[]
FROM user_on_organization m
JOIN organization o ON o.id = m.organization_id
JOIN organization_administrator_bootstrap b ON b.organization_id = o.id
JOIN "user" u ON u.id = m.user_id
WHERE m.deleted_at IS NULL
  AND u.deleted_at IS NULL AND u.type = 'human' AND u.external_id NOT LIKE 'system:%'
  AND NOT EXISTS (
    SELECT 1 FROM user_organization_authorization a
    WHERE a.organization_id = o.id AND a.user_id = u.id
  )
-- Take the usual organization lock before inserting, so a concurrent tenant
-- deletion cannot leave a candidate whose membership has cascaded away.
ORDER BY o.id, u.id
FOR NO KEY UPDATE OF o
ON CONFLICT (organization_id, user_id) DO NOTHING;

-- +goose Down
-- No automatic revocation: a backfilled assignment is now an ordinary policy,
-- indistinguishable from a Viewer assignment made or reaffirmed by an admin.
SELECT 1;
