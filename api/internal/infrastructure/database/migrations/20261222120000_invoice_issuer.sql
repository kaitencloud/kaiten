-- +goose Up
-- +goose StatementBegin
-- Who issues an invoice: the route it takes once composed. The first step
-- towards a payment provider that collects without issuing the invoice
-- (kaitencloud/brain#145, lot 1).
--
--   PROVIDER  the payment provider numbers it, adds its tax, sends it and
--             collects it: the invoice waits in the push queue (Stripe).
--   HANDOFF   a system of the organization's issues it from the handoff
--             queue: the invoice is MANUAL (NOOP).
--
-- Until now the provider said it: NOOP hands off, every other provider issues.
-- A provider that collects a payment without issuing the invoice breaks that
-- rule, and a CHECK cannot read a provider's capabilities, so the route is
-- written on the row. It is decided wherever the provider is written -- at
-- insertion, and when a held draft is released or recomposed -- from whether
-- that provider pushes invoices, and an issued invoice keeps it.
--
-- Every invoice today took the route its provider implied, and the backfill
-- says so. No provider collects without issuing yet: until one does, the
-- column always equals what provider_kind implied.
CREATE TYPE "invoice_issuer" AS ENUM ('PROVIDER', 'HANDOFF');

ALTER TABLE "instance_invoice" ADD COLUMN "issuer" "invoice_issuer";
UPDATE "instance_invoice"
SET "issuer" = CASE WHEN "provider_kind" = 'NOOP' THEN 'HANDOFF'::"invoice_issuer" ELSE 'PROVIDER'::"invoice_issuer" END;
ALTER TABLE "instance_invoice" ALTER COLUMN "issuer" SET NOT NULL;

-- The rules 20261022110000 wrote per provider, restated per issuer.
--
-- PROVIDER is unchanged: a provider that is not NOOP, never MANUAL.
--
-- HANDOFF is what NOOP allowed, with two changes. PAYMENT_FAILED is allowed
-- when a provider collects the invoice, so when it is not NOOP: there is no
-- provider invoice behind it, so no external_invoice_id either. And a draft
-- is a held one: a draft that is not held waits in the push queue, which is
-- the provider's route.
--
-- That last rule also covers the rolling upgrade. The previous version of
-- the API, still running while this one is rolled out, recomposes a held
-- draft onto the subscription's current provider without rewriting its
-- issuer. Onto NOOP, the row is refused (a PROVIDER invoice of NOOP); from
-- NOOP, a draft that stays held is accepted and takes its issuer when it is
-- released, and one released at once is refused (an unheld HANDOFF draft)
-- rather than left in the push queue under the wrong issuer. A refused
-- recompose rolls back, and is done again by the new version.
ALTER TABLE "instance_invoice" DROP CONSTRAINT "instance_invoice_provider_status_check";
ALTER TABLE "instance_invoice"
  ADD CONSTRAINT "instance_invoice_provider_status_check" CHECK (
    ("issuer" = 'PROVIDER' AND "provider_kind" <> 'NOOP' AND "status" <> 'MANUAL')
      OR
    ("issuer" = 'HANDOFF'
      AND "status" NOT IN ('PUSHED', 'PUSH_FAILED')
      AND ("status" <> 'PAYMENT_FAILED' OR "provider_kind" <> 'NOOP')
      AND ("status" <> 'DRAFT' OR "hold_reason" IS NOT NULL)
      AND "external_invoice_id" IS NULL
      AND "provider_status" IS NULL
      AND "reconciliation_status" IS NULL)
    );

-- A provider invoice behind every pushed or failed payment: of the provider
-- that issued it. A handed-off invoice whose payment failed has none.
ALTER TABLE "instance_invoice" DROP CONSTRAINT "instance_invoice_pushed_check";
ALTER TABLE "instance_invoice"
  ADD CONSTRAINT "instance_invoice_pushed_check" CHECK (
    "issuer" <> 'PROVIDER' OR "status" NOT IN ('PUSHED', 'PAYMENT_FAILED') OR "external_invoice_id" IS NOT NULL
    );

-- The migration runs before the API is replaced, so the previous version
-- still inserts invoices without the column while this one is rolled out.
-- Those take the route their provider implied, which is right as long as
-- every provider other than NOOP pushes invoices. The migration that brings
-- a provider that collects without issuing drops this trigger: by then every
-- running version writes the column.
CREATE FUNCTION instance_invoice_issuer_default() RETURNS TRIGGER
  LANGUAGE plpgsql AS
$$
BEGIN
  IF NEW."issuer" IS NULL THEN
    NEW."issuer" := CASE WHEN NEW."provider_kind" = 'NOOP' THEN 'HANDOFF'::"invoice_issuer" ELSE 'PROVIDER'::"invoice_issuer" END;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "instance_invoice_issuer_default_trigger"
  BEFORE INSERT ON "instance_invoice"
  FOR EACH ROW EXECUTE FUNCTION instance_invoice_issuer_default();
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "instance_invoice" WHERE "issuer" = 'HANDOFF' AND "provider_kind" <> 'NOOP') THEN
    RAISE EXCEPTION 'instance_invoice has handed-off invoices of a provider other than NOOP; void or settle them before rolling back 20261222120000';
  END IF;
END $$;

DROP TRIGGER IF EXISTS "instance_invoice_issuer_default_trigger" ON "instance_invoice";
DROP FUNCTION IF EXISTS instance_invoice_issuer_default();

ALTER TABLE "instance_invoice" DROP CONSTRAINT "instance_invoice_pushed_check";
ALTER TABLE "instance_invoice"
  ADD CONSTRAINT "instance_invoice_pushed_check" CHECK (
    "status" NOT IN ('PUSHED', 'PAYMENT_FAILED') OR "external_invoice_id" IS NOT NULL
    );

ALTER TABLE "instance_invoice" DROP CONSTRAINT "instance_invoice_provider_status_check";
ALTER TABLE "instance_invoice"
  ADD CONSTRAINT "instance_invoice_provider_status_check" CHECK (
    ("provider_kind" = 'NOOP'
      AND "status" NOT IN ('PUSHED', 'PUSH_FAILED', 'PAYMENT_FAILED')
      AND "external_invoice_id" IS NULL
      AND "provider_status" IS NULL
      AND "reconciliation_status" IS NULL)
      OR
    ("provider_kind" <> 'NOOP' AND "status" <> 'MANUAL')
    );

ALTER TABLE "instance_invoice" DROP COLUMN IF EXISTS "issuer";
DROP TYPE IF EXISTS "invoice_issuer";
-- +goose StatementEnd
