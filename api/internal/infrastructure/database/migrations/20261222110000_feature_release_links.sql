-- +goose Up
-- +goose StatementBegin
-- The Releases named as carrying a Feature. A Feature can be named for several
-- Releases and a Release for several Features. An entry follows the id of
-- the Release while it exists, and its slug and version are read from it.
--
-- As a link to a flag or to an entitlement, each entry is a row of its own with
-- its own dates, and an ended entry is kept: the row says when the Release was
-- named, by whom, when and how that ended. Every such fact is also an entry of
-- feature_history, whose kind CARRIED (feature_history_carried_kind) is pinned
-- here by its branch of feature_history_kind_check.

-- release_id follows the Release while it exists. A Release deletion that
-- reaches the table empties the id alone (a bare SET NULL over a composite key
-- would null organization_id too, see 20260816010000), like
-- feature_history_release_id_fkey. release_slug and release_version are the
-- copy of what the Release was called when the entry ended: NULL while the entry
-- is live, when they are read from the Release itself.
--
-- Nothing here requires a live entry to have a Release: an organization is
-- deleted by cascade, and a rule the SET NULL could violate might refuse that
-- deletion depending on the order of the cascade. Ending a Release's entries
-- before it is deleted is the writer's to do, not the database's.
CREATE TABLE "feature_release_link"
(
  "id"              UUID                  NOT NULL DEFAULT gen_random_uuid(),
  "organization_id" UUID                  NOT NULL,
  "feature_id"      UUID                  NOT NULL,
  "release_id"      UUID,
  "release_slug"    TEXT,
  "release_version" TEXT,
  "linked_at"       TIMESTAMP(3)          NOT NULL,
  "linked_by_id"    UUID                  NOT NULL,
  "ended_at"        TIMESTAMP(3),
  "ended_by_id"     UUID,
  "ended_as"        "feature_link_action",

  CONSTRAINT "feature_release_link_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "feature_release_link_organization_id_fkey" FOREIGN KEY ("organization_id")
    REFERENCES "organization" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  -- Only a Feature that never left PLANNED is deleted, and its entries, live or
  -- ended, go with it.
  CONSTRAINT "feature_release_link_feature_id_fkey" FOREIGN KEY ("feature_id", "organization_id")
    REFERENCES "feature" ("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE,
  -- release already has its (id, organization_id) key
  -- (release_id_organization_id_key).
  CONSTRAINT "feature_release_link_release_id_fkey" FOREIGN KEY ("release_id", "organization_id")
    REFERENCES "release" ("id", "organization_id") ON DELETE SET NULL ("release_id") ON UPDATE CASCADE,
  -- RESTRICT like every NOT NULL audit column: a user is only ever
  -- soft-deleted, so it never blocks.
  CONSTRAINT "feature_release_link_linked_by_id_fkey" FOREIGN KEY ("linked_by_id")
    REFERENCES "user" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "feature_release_link_ended_by_id_fkey" FOREIGN KEY ("ended_by_id")
    REFERENCES "user" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  -- An entry is live or ended, never half of either: the end, its author, how
  -- it ended and the copy of the Release's slug and version come together.
  CONSTRAINT "feature_release_link_ended_check" CHECK (
    ("ended_at" IS NULL) = ("ended_by_id" IS NULL)
      AND ("ended_at" IS NULL) = ("ended_as" IS NULL)
      AND ("ended_at" IS NULL) = ("release_slug" IS NULL)
      AND ("ended_at" IS NULL) = ("release_version" IS NULL)
    ),
  -- An entry ends by an unlink or by the deletion of the Release: LINKED and
  -- ROLE_CHANGED are not ends.
  CONSTRAINT "feature_release_link_ended_as_check" CHECK (
    "ended_as" IN ('UNLINKED', 'DELETED')
    ),
  CONSTRAINT "feature_release_link_ended_at_check" CHECK (
    "ended_at" IS NULL OR "ended_at" >= "linked_at"
    )
);

-- One live entry of a Feature and a Release. An ended entry does not block a
-- new one.
CREATE UNIQUE INDEX "uq_feature_release_link_live_pair"
  ON "feature_release_link" ("feature_id", "release_id")
  WHERE "ended_at" IS NULL;
-- A Feature's entries, newest first, and the CASCADE from feature.
CREATE INDEX "idx_feature_release_link_feature"
  ON "feature_release_link" ("organization_id", "feature_id", "linked_at" DESC, "id" DESC);
-- The SET NULL a Release's deletion runs reaches the ended entries too, which
-- the unique index above leaves out; it also finds the Features that name a
-- Release.
CREATE INDEX "idx_feature_release_link_release"
  ON "feature_release_link" ("release_id")
  WHERE "release_id" IS NOT NULL;

-- What a CARRIED entry says in the history uses the columns the history already
-- has: the Release with its slug and version, as a STAGE entry, and link_action,
-- as the entries of a link. The slug and the version are always written, at the
-- instant of the fact.
--   CARRIED: one of the three actions an entry has, and the Release's copy;
--     nothing of a stage, a target, a flag or an entitlement; no note.
-- The other branches are the ones of feature_links.
ALTER TABLE "feature_history" DROP CONSTRAINT "feature_history_kind_check";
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
      WHEN 'CARRIED' THEN
        -- IS NOT NULL first, as for ENTITLEMENT_LINK. release_id is not
        -- required: a deletion of the Release empties it.
        "link_action" IS NOT NULL AND "link_action" IN ('LINKED', 'UNLINKED', 'DELETED')
          AND "release_slug" IS NOT NULL AND "release_version" IS NOT NULL
          AND "from_stage" IS NULL AND "to_stage" IS NULL
          AND "from_target_stage" IS NULL AND "from_target_period_unit" IS NULL AND "from_target_period_start" IS NULL
          AND "to_target_stage" IS NULL AND "to_target_period_unit" IS NULL AND "to_target_period_start" IS NULL
          AND "flag_id" IS NULL AND "flag_slug" IS NULL AND "flag_name" IS NULL
          AND "flag_role" IS NULL AND "from_flag_role" IS NULL
          AND "entitlement_id" IS NULL AND "entitlement_slug" IS NULL AND "entitlement_name" IS NULL
          AND "note" IS NULL
      ELSE FALSE
    END
    );
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
-- The CARRIED entries go first: the CHECK of the feature_links migration
-- refuses them.
DELETE FROM "feature_history" WHERE "kind" = 'CARRIED';

ALTER TABLE "feature_history" DROP CONSTRAINT "feature_history_kind_check";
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

DROP TABLE IF EXISTS "feature_release_link";
-- +goose StatementEnd
