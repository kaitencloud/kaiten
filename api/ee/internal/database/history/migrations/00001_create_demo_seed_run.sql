-- +goose Up
-- +goose StatementBegin
CREATE TABLE "demo_seed_run" (
  "external_organization_id" text PRIMARY KEY,
  "status" text NOT NULL CHECK ("status" IN ('running', 'succeeded', 'failed')),
  "started_at" timestamptz NOT NULL DEFAULT now(),
  "finished_at" timestamptz,
  -- Slugs of the entities the last successful seed run created in kaiten,
  -- so Reset knows exactly what to delete without listing/guessing. NULL
  -- until a seed run has ever succeeded; cleared back to NULL by Reset.
  "customer_slug" text,
  "license_slug" text,
  "instance_slug" text
);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE "demo_seed_run";
-- +goose StatementEnd
