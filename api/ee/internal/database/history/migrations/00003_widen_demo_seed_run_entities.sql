-- +goose Up
-- +goose StatementBegin
-- The three fixed slug columns assumed exactly one customer/license/instance
-- per seed run. The Kaiten Sushi Shop demo dataset seeds several of each, so
-- a single jsonb column (the seed package's own Entities struct, round-
-- tripped as JSON) replaces them -- Reset still gets back exactly the slugs
-- the seed run created, just no longer capped at one of each kind.
ALTER TABLE "demo_seed_run"
  DROP COLUMN "customer_slug",
  DROP COLUMN "license_slug",
  DROP COLUMN "instance_slug",
  ADD COLUMN "entities" jsonb;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
ALTER TABLE "demo_seed_run"
  DROP COLUMN "entities",
  ADD COLUMN "customer_slug" text,
  ADD COLUMN "license_slug" text,
  ADD COLUMN "instance_slug" text;
-- +goose StatementEnd
