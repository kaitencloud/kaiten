-- +goose Up
-- +goose StatementBegin
-- A Feature's links to feature flags and to entitlements. A flag serves one
-- Feature at a time and a Feature can have several flags; an entitlement can
-- be linked to several Features and a Feature to several entitlements. A link
-- follows the id of the flag or of the entitlement, so a renamed object stays
-- linked and its slug, name and type are read from it while it exists.
--
-- Each link is a row of its own with its own dates, and an ended link is kept:
-- the row says when the link was made, by whom, when and how it ended. Every
-- link fact is also an entry of feature_history, whose two new kinds
-- (feature_history_link_kinds) are pinned here by their branches of
-- feature_history_kind_check.

-- How a flag is used by a Feature. Optional on a link, and not checked against
-- the type of the flag when it is set.
CREATE TYPE "feature_flag_role" AS ENUM ('GATING', 'ROLLOUT', 'AB_TEST', 'KILL_SWITCH');
-- A link fact. ROLE_CHANGED only exists for a flag, the one link that has a
-- role; DELETED is the fact that the flag or the entitlement was deleted while
-- it was linked.
CREATE TYPE "feature_link_action" AS ENUM ('LINKED', 'UNLINKED', 'DELETED', 'ROLE_CHANGED');

-- A link of a Feature to a flag.
--
-- flag_id follows the flag while it exists. A flag deletion that reaches the
-- table empties the id alone (a bare SET NULL over a composite key would null
-- organization_id too, see 20260816010000), like
-- feature_history_release_id_fkey. flag_slug and flag_name are the copy of
-- what the flag was called when the link ended: NULL while the link is live,
-- when they are read from the flag itself.
--
-- Nothing here requires a live link to have a flag: an organization is deleted
-- by cascade, and a rule the SET NULL could violate might refuse that
-- deletion depending on the order of the cascade. The use cases end a flag's
-- link before they delete the flag.
CREATE TABLE "feature_flag_link"
(
  "id"              UUID                  NOT NULL DEFAULT gen_random_uuid(),
  "organization_id" UUID                  NOT NULL,
  "feature_id"      UUID                  NOT NULL,
  "flag_id"         UUID,
  "flag_slug"       TEXT,
  "flag_name"       TEXT,
  "role"            "feature_flag_role",
  "linked_at"       TIMESTAMP(3)          NOT NULL,
  "linked_by_id"    UUID                  NOT NULL,
  "ended_at"        TIMESTAMP(3),
  "ended_by_id"     UUID,
  "ended_as"        "feature_link_action",

  CONSTRAINT "feature_flag_link_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "feature_flag_link_organization_id_fkey" FOREIGN KEY ("organization_id")
    REFERENCES "organization" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  -- Only a Feature that never left PLANNED is deleted, and its links, live
  -- or ended, go with it.
  CONSTRAINT "feature_flag_link_feature_id_fkey" FOREIGN KEY ("feature_id", "organization_id")
    REFERENCES "feature" ("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "feature_flag_link_flag_id_fkey" FOREIGN KEY ("flag_id", "organization_id")
    REFERENCES "feature_flags" ("id", "organization_id") ON DELETE SET NULL ("flag_id") ON UPDATE CASCADE,
  -- RESTRICT like every NOT NULL audit column: a user is only ever
  -- soft-deleted, so it never blocks.
  CONSTRAINT "feature_flag_link_linked_by_id_fkey" FOREIGN KEY ("linked_by_id")
    REFERENCES "user" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "feature_flag_link_ended_by_id_fkey" FOREIGN KEY ("ended_by_id")
    REFERENCES "user" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  -- A link is live or ended, never half of either: the end, its author, how
  -- it ended and the copy of the flag's names come together.
  CONSTRAINT "feature_flag_link_ended_check" CHECK (
    ("ended_at" IS NULL) = ("ended_by_id" IS NULL)
      AND ("ended_at" IS NULL) = ("ended_as" IS NULL)
      AND ("ended_at" IS NULL) = ("flag_slug" IS NULL)
      AND ("ended_at" IS NULL) = ("flag_name" IS NULL)
    ),
  -- A link ends by an unlink or by the deletion of the flag: LINKED and
  -- ROLE_CHANGED are facts of a live link, not ends.
  CONSTRAINT "feature_flag_link_ended_as_check" CHECK (
    "ended_as" IN ('UNLINKED', 'DELETED')
    ),
  CONSTRAINT "feature_flag_link_ended_at_check" CHECK (
    "ended_at" IS NULL OR "ended_at" >= "linked_at"
    )
);

-- A flag serves one Feature at a time. It also forbids a second live link of
-- the same pair. An ended link does not count, so a flag can be linked again,
-- to the same Feature or to another.
CREATE UNIQUE INDEX "uq_feature_flag_link_live_flag"
  ON "feature_flag_link" ("flag_id")
  WHERE "ended_at" IS NULL;
-- A Feature's links, newest first, and the CASCADE from feature.
CREATE INDEX "idx_feature_flag_link_feature"
  ON "feature_flag_link" ("organization_id", "feature_id", "linked_at" DESC, "id" DESC);
-- The SET NULL a flag's deletion runs reaches the ended links too, which the
-- unique index above leaves out.
CREATE INDEX "idx_feature_flag_link_flag"
  ON "feature_flag_link" ("flag_id")
  WHERE "flag_id" IS NOT NULL;

-- A link of a Feature to an entitlement. The same as for a flag, without a
-- role: an entitlement is many to many with Features, so what is unique is the
-- live pair.
CREATE TABLE "feature_entitlement_link"
(
  "id"                UUID                  NOT NULL DEFAULT gen_random_uuid(),
  "organization_id"   UUID                  NOT NULL,
  "feature_id"        UUID                  NOT NULL,
  "entitlement_id"    UUID,
  "entitlement_slug"  TEXT,
  "entitlement_name"  TEXT,
  "linked_at"         TIMESTAMP(3)          NOT NULL,
  "linked_by_id"      UUID                  NOT NULL,
  "ended_at"          TIMESTAMP(3),
  "ended_by_id"       UUID,
  "ended_as"          "feature_link_action",

  CONSTRAINT "feature_entitlement_link_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "feature_entitlement_link_organization_id_fkey" FOREIGN KEY ("organization_id")
    REFERENCES "organization" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "feature_entitlement_link_feature_id_fkey" FOREIGN KEY ("feature_id", "organization_id")
    REFERENCES "feature" ("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE,
  -- entitlement already has its (id, organization_id) key
  -- (entitlement_id_organization_id_key).
  CONSTRAINT "feature_entitlement_link_entitlement_id_fkey" FOREIGN KEY ("entitlement_id", "organization_id")
    REFERENCES "entitlement" ("id", "organization_id") ON DELETE SET NULL ("entitlement_id") ON UPDATE CASCADE,
  CONSTRAINT "feature_entitlement_link_linked_by_id_fkey" FOREIGN KEY ("linked_by_id")
    REFERENCES "user" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "feature_entitlement_link_ended_by_id_fkey" FOREIGN KEY ("ended_by_id")
    REFERENCES "user" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "feature_entitlement_link_ended_check" CHECK (
    ("ended_at" IS NULL) = ("ended_by_id" IS NULL)
      AND ("ended_at" IS NULL) = ("ended_as" IS NULL)
      AND ("ended_at" IS NULL) = ("entitlement_slug" IS NULL)
      AND ("ended_at" IS NULL) = ("entitlement_name" IS NULL)
    ),
  CONSTRAINT "feature_entitlement_link_ended_as_check" CHECK (
    "ended_as" IN ('UNLINKED', 'DELETED')
    ),
  CONSTRAINT "feature_entitlement_link_ended_at_check" CHECK (
    "ended_at" IS NULL OR "ended_at" >= "linked_at"
    )
);

-- One live link of a Feature and an entitlement. An ended link does not
-- block a new one.
CREATE UNIQUE INDEX "uq_feature_entitlement_link_live_pair"
  ON "feature_entitlement_link" ("feature_id", "entitlement_id")
  WHERE "ended_at" IS NULL;
-- A Feature's links, newest first, and the CASCADE from feature.
CREATE INDEX "idx_feature_entitlement_link_feature"
  ON "feature_entitlement_link" ("organization_id", "feature_id", "linked_at" DESC, "id" DESC);
-- The SET NULL an entitlement's deletion runs reaches the ended links too,
-- which the unique index above leaves out; it also finds the Features linked
-- to an entitlement.
CREATE INDEX "idx_feature_entitlement_link_entitlement"
  ON "feature_entitlement_link" ("entitlement_id")
  WHERE "entitlement_id" IS NOT NULL;

-- What a link fact says in the history, by typed columns like the Release and
-- the target. In the history the slug and the name are always written, at the
-- instant of the fact: they say what the object was called then, whereas on a
-- live link they are read from the object. flag_id and entitlement_id follow
-- the object while it exists and SET NULL empties the id alone once it is
-- deleted, the copy staying in place.
--   link_action: what happened, for both kinds.
--   flag_role: the role after the fact, or the role the link had for an
--     UNLINKED or DELETED one; from_flag_role: the role before a ROLE_CHANGED.
ALTER TABLE "feature_history"
  ADD COLUMN "link_action"      "feature_link_action",
  ADD COLUMN "flag_id"          UUID,
  ADD COLUMN "flag_slug"        TEXT,
  ADD COLUMN "flag_name"        TEXT,
  ADD COLUMN "flag_role"        "feature_flag_role",
  ADD COLUMN "from_flag_role"   "feature_flag_role",
  ADD COLUMN "entitlement_id"   UUID,
  ADD COLUMN "entitlement_slug" TEXT,
  ADD COLUMN "entitlement_name" TEXT;

ALTER TABLE "feature_history"
  ADD CONSTRAINT "feature_history_flag_id_fkey" FOREIGN KEY ("flag_id", "organization_id")
    REFERENCES "feature_flags" ("id", "organization_id") ON DELETE SET NULL ("flag_id") ON UPDATE CASCADE,
  ADD CONSTRAINT "feature_history_entitlement_id_fkey" FOREIGN KEY ("entitlement_id", "organization_id")
    REFERENCES "entitlement" ("id", "organization_id") ON DELETE SET NULL ("entitlement_id") ON UPDATE CASCADE;

-- Each kind has its branch, and a kind without one is refused. The STAGE and
-- TARGET branches are the ones of the Feature's migration and also keep every link
-- column empty.
--   FLAG_LINK: a link action and the flag's copy; nothing of a stage, a
--     Release, a target or an entitlement; no note. A role before is only for
--     a ROLE_CHANGED, which changes the role.
--   ENTITLEMENT_LINK: one of the three actions an entitlement link has, and
--     the entitlement's copy; nothing of a stage, a Release, a target or a
--     flag; no note.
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

-- The SET NULLs a flag's and an entitlement's deletions run, as for release_id.
CREATE INDEX "idx_feature_history_flag"
  ON "feature_history" ("flag_id")
  WHERE "flag_id" IS NOT NULL;
CREATE INDEX "idx_feature_history_entitlement"
  ON "feature_history" ("entitlement_id")
  WHERE "entitlement_id" IS NOT NULL;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
-- The entries of the two kinds go first: the CHECK of the Feature's migration refuses
-- them, and the columns that carry them are dropped.
DELETE FROM "feature_history" WHERE "kind" IN ('FLAG_LINK', 'ENTITLEMENT_LINK');

ALTER TABLE "feature_history" DROP CONSTRAINT "feature_history_kind_check";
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

DROP INDEX IF EXISTS "idx_feature_history_entitlement";
DROP INDEX IF EXISTS "idx_feature_history_flag";
ALTER TABLE "feature_history"
  DROP CONSTRAINT IF EXISTS "feature_history_entitlement_id_fkey",
  DROP CONSTRAINT IF EXISTS "feature_history_flag_id_fkey",
  DROP COLUMN IF EXISTS "entitlement_name",
  DROP COLUMN IF EXISTS "entitlement_slug",
  DROP COLUMN IF EXISTS "entitlement_id",
  DROP COLUMN IF EXISTS "from_flag_role",
  DROP COLUMN IF EXISTS "flag_role",
  DROP COLUMN IF EXISTS "flag_name",
  DROP COLUMN IF EXISTS "flag_slug",
  DROP COLUMN IF EXISTS "flag_id",
  DROP COLUMN IF EXISTS "link_action";

DROP TABLE IF EXISTS "feature_entitlement_link";
DROP TABLE IF EXISTS "feature_flag_link";
DROP TYPE IF EXISTS "feature_link_action";
DROP TYPE IF EXISTS "feature_flag_role";
-- +goose StatementEnd
