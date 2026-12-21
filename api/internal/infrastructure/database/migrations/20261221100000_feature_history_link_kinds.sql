-- +goose Up
-- +goose StatementBegin
-- The two history kinds of a Feature's links, alone in their migration:
-- PostgreSQL cannot use a value added by ALTER TYPE ... ADD VALUE in the
-- transaction that adds it, and the migration that follows (feature_links)
-- uses both in feature_history_kind_check. The Feature's own migration
-- (feature) announced them: each ships with
-- its columns and its branch of that check, in the migration that follows.
ALTER TYPE "feature_history_kind" ADD VALUE 'FLAG_LINK';
ALTER TYPE "feature_history_kind" ADD VALUE 'ENTITLEMENT_LINK';
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
-- PostgreSQL has no ALTER TYPE ... DROP VALUE. The Down of feature_links has
-- already deleted the entries of both kinds, so none is left to refuse here;
-- the guard only catches a database that ran this Down on its own. The type
-- is rebuilt without the two values: rename it, create it again with the
-- labels of the Feature's migration, re-type the column, drop the old type. The CHECK
-- compares kind with literals and would be re-parsed against the renamed
-- type, so it is dropped first and recreated verbatim from the Feature's migration.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "feature_history" WHERE "kind" IN ('FLAG_LINK', 'ENTITLEMENT_LINK')) THEN
    RAISE EXCEPTION 'feature_history has FLAG_LINK or ENTITLEMENT_LINK entries; roll back the feature_links migration first, which deletes them';
  END IF;
END $$;

ALTER TABLE "feature_history" DROP CONSTRAINT "feature_history_kind_check";

ALTER TYPE "feature_history_kind" RENAME TO "feature_history_kind_old";
CREATE TYPE "feature_history_kind" AS ENUM ('STAGE', 'TARGET');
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
      WHEN 'TARGET' THEN
        "from_stage" IS NULL AND "to_stage" IS NULL
          AND "release_id" IS NULL AND "release_slug" IS NULL AND "release_version" IS NULL
          AND "note" IS NULL
          AND ("from_target_stage" IS NOT NULL OR "to_target_stage" IS NOT NULL)
          AND ("from_target_stage", "from_target_period_unit", "from_target_period_start")
                IS DISTINCT FROM ("to_target_stage", "to_target_period_unit", "to_target_period_start")
      ELSE FALSE
    END
    );
-- +goose StatementEnd
