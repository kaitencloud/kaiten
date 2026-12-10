-- +goose Up
-- +goose StatementBegin
-- A working note on one cell of a licence version: the version, an entitlement,
-- a text and whether the cell is still to decide. It sits beside the grant,
-- never on it: a cell with no grant holds a note too, the grant's update
-- replaces the whole grant, the grant is a webhook payload, and what an
-- instance may use is read from the grant rows. A row here grants nothing.
--
-- One row per (version, entitlement). An empty note that is not to decide is
-- no row at all: the write deletes it, and the CHECK keeps it that way.
--
-- The rules that read other rows are the use cases': to_decide only on a DRAFT
-- version, never beside a grant (a new grant clears it), and no publication of
-- a version that still has one.
--
-- Both foreign keys cascade: a note never keeps a version or an entitlement
-- from being deleted. They are composite with organization_id, so a note can
-- only name a version and an entitlement of its own organization.
--
-- The bound is the API's maxLength on note, in characters: length() on text
-- counts characters, as JSON Schema's maxLength does.
CREATE TABLE "license_entitlement_note"
(
  "id"              UUID         NOT NULL DEFAULT gen_random_uuid(),
  "organization_id" UUID         NOT NULL,
  "license_id"      UUID         NOT NULL,
  "entitlement_id"  UUID         NOT NULL,
  "note"            TEXT         NOT NULL DEFAULT '',
  "to_decide"       BOOLEAN      NOT NULL DEFAULT FALSE,
  "created_at"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_by_id"   UUID         NOT NULL,
  "updated_at"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_by_id"   UUID         NOT NULL,

  CONSTRAINT "license_entitlement_note_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "license_entitlement_note_license_id_entitlement_id_key" UNIQUE ("license_id", "entitlement_id"),
  CONSTRAINT "license_entitlement_note_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "license_entitlement_note_license_id_fkey" FOREIGN KEY ("license_id", "organization_id")
    REFERENCES "license" ("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "license_entitlement_note_entitlement_id_fkey" FOREIGN KEY ("entitlement_id", "organization_id")
    REFERENCES "entitlement" ("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "license_entitlement_note_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "user" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "license_entitlement_note_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "user" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "license_entitlement_note_note_length_check" CHECK (length("note") <= 500),
  CONSTRAINT "license_entitlement_note_not_empty_check" CHECK ("note" <> '' OR "to_decide")
);

-- The cascade from a deleted entitlement, and the matrix's read of a page of
-- versions, which the unique key above serves by license_id.
CREATE INDEX "idx_license_entitlement_note_entitlement"
  ON "license_entitlement_note" ("entitlement_id");
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS "license_entitlement_note";
-- +goose StatementEnd
