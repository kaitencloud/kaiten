-- +goose Up
-- +goose StatementBegin
-- inbox_events records that a given message from a given source has
-- already been processed, so an at-least-once delivery of the same message
-- (e.g. a Dapr pub/sub redelivery after a transient error) can be
-- recognised and skipped rather than reprocessed.
--
-- Mirrors kaiten/api's own inbox_events (kaitencloud/kaiten#236), grounded
-- in the same kind of gap in this service: internal/modules/outboundwebhooks
-- /delivery consumes kaiten's outbox/CDC event feed over Dapr pub/sub from
-- the "kaiten.events" topic and returns RETRY to Dapr on transient errors,
-- with no deduplication today.
--
-- organization_id is text, not a foreign key: saas-api owns its own
-- dedicated database and has no local "organization" table to reference
-- (kaiten/api does) -- it's kaiten's own organization id, carried through
-- verbatim from the CDC event, same as every other consumer here treats it.
--
-- source scopes the dedup key per consumer, not just per topic: two
-- different modules consuming the same CDC topic must not collide on each
-- other's dedup state for the same event id.
CREATE TABLE "inbox_events"
(
  "id"              UUID        NOT NULL DEFAULT gen_random_uuid(),
  "organization_id" TEXT        NOT NULL,
  "source"          TEXT        NOT NULL,
  "message_id"      TEXT        NOT NULL,
  "processed_at"    TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT "inbox_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inbox_events_org_source_message_key" UNIQUE ("organization_id", "source", "message_id")
);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS "inbox_events";
-- +goose StatementEnd
