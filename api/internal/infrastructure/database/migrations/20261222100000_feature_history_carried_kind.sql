-- +goose Up
-- +goose StatementBegin
-- The history kind of what a Feature is carried by, alone in its migration:
-- PostgreSQL cannot use a value added by ALTER TYPE ... ADD VALUE in the
-- transaction that adds it, and the migration that follows
-- (feature_release_links) uses it in feature_history_kind_check. The Feature's
-- own migration (feature) announced it.
ALTER TYPE "feature_history_kind" ADD VALUE 'CARRIED';
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
-- PostgreSQL has no ALTER TYPE ... DROP VALUE. The Down of
-- feature_release_links has already deleted the entries of this kind, so none
-- is left to refuse here; the guard only catches a database that ran this Down
-- on its own. The type is rebuilt without the value: rename it, create it again
-- with the labels it had, re-type the column, drop the old type. The CHECK
-- compares kind with literals and would be re-parsed against the renamed type,
-- so it is dropped first and recreated verbatim from the feature_links
-- migration.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "feature_history" WHERE "kind" = 'CARRIED') THEN
    RAISE EXCEPTION 'feature_history has CARRIED entries; roll back the feature_release_links migration first, which deletes them';
  END IF;
END $$;

ALTER TABLE "feature_history" DROP CONSTRAINT "feature_history_kind_check";

ALTER TYPE "feature_history_kind" RENAME TO "feature_history_kind_old";
CREATE TYPE "feature_history_kind" AS ENUM ('STAGE', 'TARGET', 'FLAG_LINK', 'ENTITLEMENT_LINK');
ALTER TABLE "feature_history"
  ALTER COLUMN "kind" TYPE "feature_history_kind" USING "kind"::text::"feature_history_kind";
DROP TYPE "feature_history_kind_old";

ALTER TABLE "feature_history"
  ADD CONSTRAINT "feature_history_kind_check" CHECK (
    CASE "kind"
      WHEN 'STAGE' THEN
        "to_stage" IS NOT NULL
          AND "from_stage" IS DISTINCT FROM "to_stage"
          AND "from_target_stage" IS NULL AND "from_target_period_unit" IS NULL AND "from_target_period_start" IS NULL
          AND "to_target_stage" IS NULL AND "to_target_period_unit" IS NULL AND "to_target_period_start" IS NULL
          AND "link_action" IS NULL
          AND "flag_id" IS NULL AND "flag_slug" IS NULL AND "flag_name" IS NULL
          AND "flag_role" IS NULL AND "from_flag_role" IS NULL
          AND "entitlement_id" IS NULL AND "entitlement_slug" IS NULL AND "entitlement_name" IS NULL
      WHEN 'TARGET' THEN
        "from_stage" IS NULL AND "to_stage" IS NULL
          AND "release_id" IS NULL AND "release_slug" IS NULL AND "release_version" IS NULL
          AND "note" IS NULL
          AND ("from_target_stage" IS NOT NULL OR "to_target_stage" IS NOT NULL)
          AND ("from_target_stage", "from_target_period_unit", "from_target_period_start")
                IS DISTINCT FROM ("to_target_stage", "to_target_period_unit", "to_target_period_start")
          AND "link_action" IS NULL
          AND "flag_id" IS NULL AND "flag_slug" IS NULL AND "flag_name" IS NULL
          AND "flag_role" IS NULL AND "from_flag_role" IS NULL
          AND "entitlement_id" IS NULL AND "entitlement_slug" IS NULL AND "entitlement_name" IS NULL
      WHEN 'FLAG_LINK' THEN
        "link_action" IS NOT NULL
          AND "flag_slug" IS NOT NULL AND "flag_name" IS NOT NULL
          AND "from_stage" IS NULL AND "to_stage" IS NULL
          AND "release_id" IS NULL AND "release_slug" IS NULL AND "release_version" IS NULL
          AND "from_target_stage" IS NULL AND "from_target_period_unit" IS NULL AND "from_target_period_start" IS NULL
          AND "to_target_stage" IS NULL AND "to_target_period_unit" IS NULL AND "to_target_period_start" IS NULL
          AND "entitlement_id" IS NULL AND "entitlement_slug" IS NULL AND "entitlement_name" IS NULL
          AND "note" IS NULL
          AND CASE "link_action"
                WHEN 'ROLE_CHANGED' THEN "from_flag_role" IS DISTINCT FROM "flag_role"
                ELSE "from_flag_role" IS NULL
              END
      WHEN 'ENTITLEMENT_LINK' THEN
        -- IS NOT NULL first: a NULL action would make the IN unknown, and a
        -- CHECK passes on unknown.
        "link_action" IS NOT NULL AND "link_action" IN ('LINKED', 'UNLINKED', 'DELETED')
          AND "entitlement_slug" IS NOT NULL AND "entitlement_name" IS NOT NULL
          AND "from_stage" IS NULL AND "to_stage" IS NULL
          AND "release_id" IS NULL AND "release_slug" IS NULL AND "release_version" IS NULL
          AND "from_target_stage" IS NULL AND "from_target_period_unit" IS NULL AND "from_target_period_start" IS NULL
          AND "to_target_stage" IS NULL AND "to_target_period_unit" IS NULL AND "to_target_period_start" IS NULL
          AND "flag_id" IS NULL AND "flag_slug" IS NULL AND "flag_name" IS NULL
          AND "flag_role" IS NULL AND "from_flag_role" IS NULL
          AND "note" IS NULL
      ELSE FALSE
    END
    );
-- +goose StatementEnd
