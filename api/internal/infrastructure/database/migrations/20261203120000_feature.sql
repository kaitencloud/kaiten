-- +goose Up
-- +goose StatementBegin
-- The feature catalogue (lot 1, step 1): a Feature is a capability of the
-- vendor's product, declared once and recognised by its name, at a stage of
-- its lifecycle, with an optional target and flat tags. feature holds its
-- current state; feature_history holds every dated fact about it, by kind.
--
-- Purely additive: three types, two tables, and the (id, organization_id) key
-- release never needed until something referenced it compositely.

-- The six stages, upper case as the API spells them. A target names one too.
CREATE TYPE "feature_stage" AS ENUM ('PLANNED', 'ALPHA', 'BETA', 'GA', 'DEPRECATED', 'ARCHIVED');
-- A target is a period, never a day: a year, a half, a quarter or a month,
-- stored as its unit and its first day.
CREATE TYPE "feature_target_period_unit" AS ENUM ('YEAR', 'HALF', 'QUARTER', 'MONTH');
-- The kinds this step writes. The API already declares FLAG_LINK,
-- ENTITLEMENT_LINK and CARRIED; each is added here with ALTER TYPE ... ADD
-- VALUE when the step that writes it ships, alone in its own migration (see
-- 20261022180000), together with its columns and its branch of
-- feature_history_kind_check.
CREATE TYPE "feature_history_kind" AS ENUM ('STAGE', 'TARGET');

-- feature_history is the first table to reference release compositely.
-- (id) is the primary key, so this cannot fail.
ALTER TABLE "release"
  ADD CONSTRAINT "release_id_organization_id_key" UNIQUE ("id", "organization_id");

-- A Feature's current state. slug is unique in the organization and
-- immutable: no UPDATE sets it, and only a deletion frees it, which only a
-- Feature that never left PLANNED gets. name, description, tags and the target
-- change through the update; stage and stage_since only through the change of
-- stage, which writes its history entry in the same transaction.
--
-- stage has no default, for the reason license.lifecycle_state has none: the
-- one path that creates a Feature also writes its first STAGE entry, and a
-- default would let an INSERT skip it. stage_since is the created_at of the
-- STAGE entry that moved the Feature to its stage, read from the clock the
-- write reads after the Feature's lock.
--
-- The target is the stage aimed at and a period, as its unit and first day:
-- all three or none. The second CHECK keeps the start on a boundary of its
-- unit, so one period has one spelling and periods sort by their start.
--
-- tags is a flat list of labels, TEXT[] like publishable_key.allowed_origins.
-- The use case checks their format, removes duplicates and sorts them. Not
-- indexed: an organization's catalogue is read through its
-- (organization_id, created_at) index and filtered.
CREATE TABLE "feature"
(
  "id"                  UUID                         NOT NULL DEFAULT gen_random_uuid(),
  "organization_id"     UUID                         NOT NULL,
  "slug"                TEXT                         NOT NULL,
  "name"                TEXT                         NOT NULL,
  "description"         TEXT,
  "stage"               "feature_stage"              NOT NULL,
  "stage_since"         TIMESTAMP(3)                 NOT NULL,
  "target_stage"        "feature_stage",
  "target_period_unit"  "feature_target_period_unit",
  "target_period_start" DATE,
  "tags"                TEXT[]                       NOT NULL DEFAULT '{}',
  "created_at"          TIMESTAMP(3)                 NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_by_id"       UUID                         NOT NULL,
  "updated_at"          TIMESTAMP(3)                 NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_by_id"       UUID                         NOT NULL,

  CONSTRAINT "feature_pkey" PRIMARY KEY ("id"),
  -- The target of feature_history's key, and of the link tables to come.
  CONSTRAINT "feature_id_organization_id_key" UNIQUE ("id", "organization_id"),
  CONSTRAINT "feature_organization_id_slug_key" UNIQUE ("organization_id", "slug"),
  CONSTRAINT "feature_organization_id_fkey" FOREIGN KEY ("organization_id")
    REFERENCES "organization" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "feature_created_by_id_fkey" FOREIGN KEY ("created_by_id")
    REFERENCES "user" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "feature_updated_by_id_fkey" FOREIGN KEY ("updated_by_id")
    REFERENCES "user" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "feature_target_check" CHECK (
    ("target_stage" IS NULL) = ("target_period_unit" IS NULL)
      AND ("target_stage" IS NULL) = ("target_period_start" IS NULL)
    ),
  CONSTRAINT "feature_target_period_start_check" CHECK (
    "target_period_start" IS NULL
      OR (extract(day FROM "target_period_start") = 1
        AND CASE "target_period_unit"
              WHEN 'YEAR' THEN extract(month FROM "target_period_start") = 1
              WHEN 'HALF' THEN extract(month FROM "target_period_start") IN (1, 7)
              WHEN 'QUARTER' THEN extract(month FROM "target_period_start") IN (1, 4, 7, 10)
              WHEN 'MONTH' THEN TRUE
              ELSE FALSE
            END)
    ),
  CONSTRAINT "feature_tags_check" CHECK (
    cardinality("tags") <= 20 AND array_position("tags", NULL) IS NULL
    )
);

-- GET /features keysets on (created_at DESC, id DESC), like every other list.
CREATE INDEX "idx_feature_org_created_at"
  ON "feature" ("organization_id", "created_at" DESC, "id" DESC);

-- Every dated fact about a Feature, one row per fact, on the model of the
-- deployment log. Append-only by convention: InsertFeatureHistory is the only
-- statement that writes it, and nothing updates or deletes a row apart from
-- the two referential actions below. No retention: neither the audit-trail
-- retention nor the transport sweep reads it.
--
-- Order. seq is the recording order, drawn from an identity at insert time:
-- every write of a Feature's history holds the Feature's row lock first, so a
-- later entry of one Feature always draws a higher seq, and the history reads
-- newest first by seq alone. Never by id, a random UUIDv4. created_at is the
-- instant the write read after that lock: the date an entry shows, not its
-- sort key.
--
-- Kinds. Typed columns per kind, each kind pinned by its branch of
-- feature_history_kind_check, rather than a JSON payload: a reference needs a
-- foreign key with its own ON DELETE action, and a fact needs a CHECK. A kind
-- without a branch is refused (ELSE FALSE), so a new kind ships with its rule.
--   STAGE: from_stage (NULL on the entry that creates the Feature), to_stage,
--     optionally the Release the change came with, and a note.
--   TARGET: the target before and after, so that one row reads whether a
--     target was set (from NULL), moved (both) or removed (to NULL).
--
-- release_id follows the Release while it exists. A Release named on an entry
-- can still be deleted: SET NULL empties the id alone (a bare SET NULL over a
-- composite key would null organization_id too, see 20260816010000), and
-- release_slug and release_version keep the copy. A release is write-once
-- (20260817000000), so the copy never differs from the row while it exists.
--
-- created_by_id is the actor, RESTRICT like every NOT NULL audit column: a
-- user is only ever soft-deleted, so it never blocks. CASCADE from feature:
-- only a Feature that never left PLANNED is deleted, and its history goes with
-- it.
CREATE TABLE "feature_history"
(
  "id"                       UUID                         NOT NULL DEFAULT gen_random_uuid(),
  "seq"                      BIGINT                       NOT NULL GENERATED ALWAYS AS IDENTITY,
  "organization_id"          UUID                         NOT NULL,
  "feature_id"               UUID                         NOT NULL,
  "kind"                     "feature_history_kind"       NOT NULL,
  "from_stage"               "feature_stage",
  "to_stage"                 "feature_stage",
  "release_id"               UUID,
  "release_slug"             TEXT,
  "release_version"          TEXT,
  "from_target_stage"        "feature_stage",
  "from_target_period_unit"  "feature_target_period_unit",
  "from_target_period_start" DATE,
  "to_target_stage"          "feature_stage",
  "to_target_period_unit"    "feature_target_period_unit",
  "to_target_period_start"   DATE,
  "note"                     TEXT,
  "created_at"               TIMESTAMP(3)                 NOT NULL,
  "created_by_id"            UUID                         NOT NULL,

  CONSTRAINT "feature_history_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "feature_history_seq_key" UNIQUE ("seq"),
  CONSTRAINT "feature_history_organization_id_fkey" FOREIGN KEY ("organization_id")
    REFERENCES "organization" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "feature_history_feature_id_fkey" FOREIGN KEY ("feature_id", "organization_id")
    REFERENCES "feature" ("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "feature_history_release_id_fkey" FOREIGN KEY ("release_id", "organization_id")
    REFERENCES "release" ("id", "organization_id") ON DELETE SET NULL ("release_id") ON UPDATE CASCADE,
  CONSTRAINT "feature_history_created_by_id_fkey" FOREIGN KEY ("created_by_id")
    REFERENCES "user" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "feature_history_kind_check" CHECK (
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
    ),
  -- The copy is whole, and survives the id: SET NULL leaves it in place.
  CONSTRAINT "feature_history_release_check" CHECK (
    ("release_slug" IS NULL) = ("release_version" IS NULL)
      AND ("release_id" IS NULL OR "release_slug" IS NOT NULL)
    ),
  -- Each side of a TARGET entry is a whole target on a period boundary, as
  -- on feature.
  CONSTRAINT "feature_history_from_target_check" CHECK (
    ("from_target_stage" IS NULL) = ("from_target_period_unit" IS NULL)
      AND ("from_target_stage" IS NULL) = ("from_target_period_start" IS NULL)
      AND ("from_target_period_start" IS NULL
        OR (extract(day FROM "from_target_period_start") = 1
          AND CASE "from_target_period_unit"
                WHEN 'YEAR' THEN extract(month FROM "from_target_period_start") = 1
                WHEN 'HALF' THEN extract(month FROM "from_target_period_start") IN (1, 7)
                WHEN 'QUARTER' THEN extract(month FROM "from_target_period_start") IN (1, 4, 7, 10)
                WHEN 'MONTH' THEN TRUE
                ELSE FALSE
              END))
    ),
  CONSTRAINT "feature_history_to_target_check" CHECK (
    ("to_target_stage" IS NULL) = ("to_target_period_unit" IS NULL)
      AND ("to_target_stage" IS NULL) = ("to_target_period_start" IS NULL)
      AND ("to_target_period_start" IS NULL
        OR (extract(day FROM "to_target_period_start") = 1
          AND CASE "to_target_period_unit"
                WHEN 'YEAR' THEN extract(month FROM "to_target_period_start") = 1
                WHEN 'HALF' THEN extract(month FROM "to_target_period_start") IN (1, 7)
                WHEN 'QUARTER' THEN extract(month FROM "to_target_period_start") IN (1, 4, 7, 10)
                WHEN 'MONTH' THEN TRUE
                ELSE FALSE
              END))
    ),
  -- The API's bounds on a note: 1 to 500 characters, not blank.
  CONSTRAINT "feature_history_note_check" CHECK (
    "note" IS NULL OR (char_length("note") BETWEEN 1 AND 500 AND char_length(btrim("note")) > 0)
    )
);

-- The history, newest first; the deletion rule's and the GA warning's
-- EXISTS; and the CASCADE from feature.
CREATE INDEX "idx_feature_history_feature_seq"
  ON "feature_history" ("organization_id", "feature_id", "seq" DESC);
-- The SET NULL a Release's deletion runs.
CREATE INDEX "idx_feature_history_release"
  ON "feature_history" ("release_id")
  WHERE "release_id" IS NOT NULL;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS "feature_history";
DROP TABLE IF EXISTS "feature";
ALTER TABLE "release" DROP CONSTRAINT IF EXISTS "release_id_organization_id_key";
DROP TYPE IF EXISTS "feature_history_kind";
DROP TYPE IF EXISTS "feature_target_period_unit";
DROP TYPE IF EXISTS "feature_stage";
-- +goose StatementEnd
