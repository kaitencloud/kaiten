-- +goose Up
-- +goose StatementBegin
-- A connector's connection made through OAuth (CR-003, kaitencloud/brain#130):
-- the Stripe connector's OAUTH kind, through Kaiten's Stripe App. Core reads
-- both tables and never writes them: the Cloud edition's exchange and token
-- store do. On Community they stay empty.
--
-- Neither holds a secret. The tokens live in Vault beside the connector's
-- settings; what is here is what must survive Vault being down (a lost
-- connection) or be found without reading Vault (an account's organizations).

-- One row per OAuth `state` handed out by "Connect": its SHA-256, never the
-- state, with who asked, for which connector and in which mode. The exchange
-- spends it once, before it expires. A row lives minutes: each new
-- authorization deletes the organization's expired ones.
CREATE TABLE "connector_authorization_state"
(
  "state_digest"    BYTEA       NOT NULL,
  "organization_id" UUID        NOT NULL,
  "user_id"         UUID        NOT NULL,
  "connector_name"  TEXT        NOT NULL,
  "livemode"        BOOLEAN     NOT NULL,
  "expires_at"      TIMESTAMPTZ NOT NULL,
  "used_at"         TIMESTAMPTZ NULL,
  "created_at"      TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT "connector_authorization_state_pkey" PRIMARY KEY ("state_digest"),
  CONSTRAINT "connector_authorization_state_digest_check" CHECK (octet_length("state_digest") = 32),
  CONSTRAINT "connector_authorization_state_expiry_check" CHECK ("expires_at" > "created_at"),
  CONSTRAINT "connector_authorization_state_organization_id_fkey" FOREIGN KEY ("organization_id")
    REFERENCES "organization" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  -- A state is good for minutes: a deleted user's pending ones go with it.
  CONSTRAINT "connector_authorization_state_user_id_fkey" FOREIGN KEY ("user_id")
    REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "connector_authorization_state_connector_name_fkey" FOREIGN KEY ("connector_name")
    REFERENCES "connector" ("name") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "connector_authorization_state_organization_id_expires_at_idx"
  ON "connector_authorization_state" ("organization_id", "expires_at");

-- The non-secret facts of an organization's OAuth connection to a connector:
-- the provider account, its mode, and whether the connection still works.
-- LOST means no credential Kaiten holds can reach the account any more (a
-- refresh refused, a refreshed token that could not be saved, the app
-- uninstalled): the organization must connect again. Billing reads it as
-- "not connected" for an OAUTH connection, and never for a key.
--
-- No foreign key to organization_connector: deactivating a connector keeps
-- its settings and its tokens, so a reactivation needs no new consent, and
-- it keeps this row with them.
CREATE TABLE "organization_connector_oauth"
(
  "organization_id"     UUID        NOT NULL,
  "connector_name"      TEXT        NOT NULL,
  "external_account_id" TEXT        NOT NULL,
  "livemode"            BOOLEAN     NOT NULL,
  "status"              TEXT        NOT NULL DEFAULT 'ACTIVE',
  "lost_at"             TIMESTAMPTZ NULL,
  "lost_reason"         TEXT        NULL,
  "connected_at"        TIMESTAMPTZ NOT NULL DEFAULT now(),
  "connected_by"        UUID        NULL,
  "created_at"          TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at"          TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT "organization_connector_oauth_pkey" PRIMARY KEY ("organization_id", "connector_name"),
  CONSTRAINT "organization_connector_oauth_account_check" CHECK ("external_account_id" <> ''),
  CONSTRAINT "organization_connector_oauth_status_check" CHECK ("status" IN ('ACTIVE', 'LOST')),
  CONSTRAINT "organization_connector_oauth_lost_reason_check"
    CHECK ("lost_reason" IN ('REFRESH_REFUSED', 'TOKEN_NOT_SAVED', 'APP_UNINSTALLED')),
  -- A lost connection says when and why; an active one says neither.
  CONSTRAINT "organization_connector_oauth_lost_check"
    CHECK (("status" = 'LOST' AND "lost_at" IS NOT NULL AND "lost_reason" IS NOT NULL)
        OR ("status" = 'ACTIVE' AND "lost_at" IS NULL AND "lost_reason" IS NULL)),
  CONSTRAINT "organization_connector_oauth_organization_id_fkey" FOREIGN KEY ("organization_id")
    REFERENCES "organization" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "organization_connector_oauth_connector_name_fkey" FOREIGN KEY ("connector_name")
    REFERENCES "connector" ("name") ON DELETE CASCADE ON UPDATE CASCADE,
  -- Who connected it is kept for the record; deleting that user keeps the
  -- connection.
  CONSTRAINT "organization_connector_oauth_connected_by_fkey" FOREIGN KEY ("connected_by")
    REFERENCES "user" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- An event received for a provider account names the organizations
-- connected to it in that mode (the webhook ingress), and the exchange looks
-- for another organization on the same account.
CREATE INDEX "organization_connector_oauth_account_idx"
  ON "organization_connector_oauth" ("external_account_id", "livemode")
  WHERE "status" = 'ACTIVE';
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS "organization_connector_oauth";
DROP TABLE IF EXISTS "connector_authorization_state";
-- +goose StatementEnd
