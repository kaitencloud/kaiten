-- +goose NO TRANSACTION
-- +goose Up
-- Look up Starter owners without scanning a fleet's instances. Build without
-- blocking writes; clear any invalid index left by an interrupted build.
DROP INDEX CONCURRENTLY IF EXISTS idx_instance_active_owner_email;
CREATE INDEX CONCURRENTLY idx_instance_active_owner_email
  ON instance (organization_id, lower(metadata->>'owner'))
  WHERE (metadata->>'owner') IS NOT NULL;

-- +goose Down
DROP INDEX CONCURRENTLY IF EXISTS idx_instance_active_owner_email;
