-- name: ClaimPushBatch :many
-- Leases the next invoices to push: due, not held, oldest first, skipping the
-- ones another replica holds. The lease (next_push_at moved to lease_until)
-- keeps another pass off an invoice while this one pushes it.
--
-- An organization whose OAuth connection to the provider's connector is LOST
-- (CR-003) is left out: its invoices wait, due, without taking the batch from
-- other organizations' at every pass, and the first pass after it connects
-- again claims them. connector_names and connector_kinds are aligned arrays,
-- the connector that activates each provider kind; a kind with none is
-- claimed as before. The record is the connector's, read whatever the
-- connection's kind: it is never for a key, and the token store deletes it
-- once a key replaces the connection or its settings are deleted, even when
-- Vault keeps the tokens. CountPushLeftOutLost counts what this leaves out,
-- for each pass to say so.
UPDATE instance_invoice i
SET next_push_at = sqlc.arg(lease_until),
    updated_at   = sqlc.arg(now)
WHERE i.id IN (SELECT q.id
               FROM instance_invoice q
               WHERE q.provider_kind <> 'NOOP'
                 AND q.provider_kind::text = ANY (sqlc.arg(kinds)::text[])
                 -- An issued invoice the provider charges stays in the queue
                 -- until the charge's outcome is known.
                 AND (q.status IN ('DRAFT', 'PUSH_FAILED')
                   OR (q.status = 'PUSHED' AND q.collection_method = 'CHARGE_AUTOMATICALLY'))
                 AND q.hold_reason IS NULL
                 AND q.next_push_at <= sqlc.arg(now)
                 AND NOT EXISTS (SELECT 1
                                 FROM organization_connector_oauth o
                                 WHERE o.organization_id = q.organization_id
                                   AND o.connector_name = (sqlc.arg(connector_names)::text[])[array_position(sqlc.arg(connector_kinds)::text[], q.provider_kind::text)]
                                   AND o.status = 'LOST')
               ORDER BY q.next_push_at
               LIMIT sqlc.arg(batch) FOR UPDATE SKIP LOCKED)
RETURNING i.id;


-- name: CountPushLeftOutLost :many
-- The due invoices ClaimPushBatch leaves out for a LOST connection, by
-- organization: the same queue and the same connectors, the record's test
-- reversed. Each pass logs them, so that an organization held back is seen.
SELECT q.organization_id, count(*)::bigint AS invoices
FROM instance_invoice q
WHERE q.provider_kind <> 'NOOP'
  AND q.provider_kind::text = ANY (sqlc.arg(kinds)::text[])
  AND (q.status IN ('DRAFT', 'PUSH_FAILED')
    OR (q.status = 'PUSHED' AND q.collection_method = 'CHARGE_AUTOMATICALLY'))
  AND q.hold_reason IS NULL
  AND q.next_push_at <= sqlc.arg(now)
  AND EXISTS (SELECT 1
              FROM organization_connector_oauth o
              WHERE o.organization_id = q.organization_id
                AND o.connector_name = (sqlc.arg(connector_names)::text[])[array_position(sqlc.arg(connector_kinds)::text[], q.provider_kind::text)]
                AND o.status = 'LOST')
GROUP BY q.organization_id
ORDER BY q.organization_id;


-- name: ReleasePushLease :exec
-- A push that found the organization's connection lost after the claim
-- (CR-003; the claim leaves out the ones lost before): the pass gives the
-- invoice back to the queue, due at once, so that the first pass after the
-- connection is back pushes it. No attempt is counted and nothing else
-- changes. Only an invoice still in the queue.
UPDATE instance_invoice
SET next_push_at = sqlc.arg(now),
    updated_at   = sqlc.arg(now)
WHERE id = sqlc.arg(id)
  AND next_push_at IS NOT NULL
  AND (status IN ('DRAFT', 'PUSH_FAILED')
    OR (status = 'PUSHED' AND collection_method = 'CHARGE_AUTOMATICALLY'));


-- name: GetInvoiceByID :one
SELECT *
FROM instance_invoice
WHERE id = sqlc.arg(id);


-- name: SetInvoiceCustomer :execrows
-- Push step 0's result. Every push write is conditional on the invoice still
-- being pushable: a void during the run leaves it untouched (0 rows).
UPDATE instance_invoice
SET external_customer_id = sqlc.arg(external_customer_id),
    updated_at           = sqlc.arg(now)
WHERE id = sqlc.arg(id)
  AND status IN ('DRAFT', 'PUSH_FAILED');


-- name: SetInvoiceDraft :execrows
-- Push step 1's result: the provider's draft.
UPDATE instance_invoice
SET external_invoice_id = sqlc.arg(external_invoice_id),
    provider_status     = 'draft',
    updated_at          = sqlc.arg(now)
WHERE id = sqlc.arg(id)
  AND status IN ('DRAFT', 'PUSH_FAILED');


-- name: SetInvoiceLines :execrows
-- Push step 2's results, and reconciliation's: the lines with their provider
-- ids and amounts.
UPDATE instance_invoice
SET lines      = sqlc.arg(lines),
    updated_at = sqlc.arg(now)
WHERE id = sqlc.arg(id)
  AND (sqlc.arg(any_status)::boolean OR status IN ('DRAFT', 'PUSH_FAILED'));


-- name: AwaitFinalization :execrows
-- Review mode: the draft is complete in the provider and waits for a human
-- to finalize it there, or for retry-push. It is not issued.
UPDATE instance_invoice
SET status          = 'DRAFT',
    next_push_at    = NULL,
    last_push_error = NULL,
    updated_at      = sqlc.arg(now)
WHERE id = sqlc.arg(id)
  AND status IN ('DRAFT', 'PUSH_FAILED')
  -- A retry-push asked for the finalization meanwhile: the push finalizes.
  AND NOT finalize_requested;


-- name: MarkPushed :one
-- Finalization, by Kaiten or seen by sync: the invoice is issued by its
-- provider.
UPDATE instance_invoice
SET status                  = 'PUSHED',
    provider_status         = sqlc.arg(provider_status),
    provider_invoice_number = sqlc.narg(provider_invoice_number),
    hosted_invoice_url      = sqlc.narg(hosted_invoice_url),
    invoice_pdf_url         = sqlc.narg(invoice_pdf_url),
    issued_at               = sqlc.arg(issued_at),
    days_until_due          = sqlc.arg(days_until_due),
    due_at                  = sqlc.arg(issued_at)::timestamp + make_interval(days => sqlc.arg(days_until_due)::integer),
    handoff_status          = sqlc.arg(handoff_status),
    pushed_at               = sqlc.arg(now),
    synced_at               = sqlc.arg(now),
    -- Charged automatically: still in the push queue, for the charge, under
    -- the run's lease; a run that dies before the charge leaves it due.
    next_push_at            = CASE WHEN collection_method = 'CHARGE_AUTOMATICALLY'
                                   THEN sqlc.arg(now)::timestamp + interval '10 minutes' END,
    last_push_error         = NULL,
    updated_at              = sqlc.arg(now)
WHERE id = sqlc.arg(id)
  AND status IN ('DRAFT', 'PUSH_FAILED')
RETURNING *;


-- name: MarkPushFailed :one
-- A failed push step: retried after a backoff.
UPDATE instance_invoice
SET status          = 'PUSH_FAILED',
    push_attempts   = push_attempts + 1,
    last_push_error = sqlc.arg(last_push_error),
    next_push_at    = sqlc.arg(next_push_at),
    updated_at      = sqlc.arg(now)
WHERE id = sqlc.arg(id)
  AND status IN ('DRAFT', 'PUSH_FAILED')
RETURNING *;


-- name: RequeuePush :one
-- retry-push: the invoice is pushed by the next pass, and finalized even in
-- review mode. A DRAFT whose push is under way keeps that push's lease: the
-- push reads finalize_requested before it leaves the draft for review.
UPDATE instance_invoice
SET finalize_requested = true,
    next_push_at       = CASE WHEN status = 'DRAFT' AND next_push_at > sqlc.arg(now)
                              THEN next_push_at ELSE sqlc.arg(now) END,
    updated_at         = sqlc.arg(now)
WHERE id = sqlc.arg(id)
  AND provider_kind <> 'NOOP'
  AND status IN ('DRAFT', 'PUSH_FAILED')
RETURNING *;


-- name: SetReconciliation :execrows
-- An invoice is reconciled once, right after its finalization. A MISMATCH of
-- an invoice charged automatically and not charged yet parks it: out of the
-- push queue, never charged, never overdue, until it is voided and
-- recomposed (§12.7 rule 8, V31-23).
UPDATE instance_invoice
SET reconciliation_status              = sqlc.arg(reconciliation_status),
    next_push_at                       = CASE
                                           WHEN sqlc.arg(reconciliation_status)::reconciliation_status = 'MISMATCH'
                                            AND collection_method = 'CHARGE_AUTOMATICALLY' AND status = 'PUSHED'
                                           THEN NULL
                                           ELSE next_push_at
                                         END,
    reconciliation_detail              = sqlc.narg(reconciliation_detail),
    reconciled_at                      = sqlc.arg(now),
    provider_total_excluding_tax_minor = sqlc.arg(provider_total_excluding_tax_minor),
    lines                              = sqlc.arg(lines),
    synced_at                          = sqlc.arg(now),
    updated_at                         = sqlc.arg(now)
WHERE id = sqlc.arg(id)
  AND reconciliation_status IS NULL;


-- name: ApplyProviderPaid :one
-- Paid in the provider, by any path. Transitions only advance.
UPDATE instance_invoice
SET status          = 'PAID',
    paid_at         = sqlc.arg(paid_at),
    provider_status = 'paid',
    next_push_at    = NULL,
    synced_at       = sqlc.arg(now),
    updated_at      = sqlc.arg(now)
WHERE id = sqlc.arg(id)
  AND status IN ('PUSHED', 'PAYMENT_FAILED', 'UNCOLLECTIBLE')
RETURNING *;


-- name: ApplyProviderUncollectible :one
UPDATE instance_invoice
SET status           = 'UNCOLLECTIBLE',
    uncollectible_at = sqlc.arg(uncollectible_at),
    provider_status  = 'uncollectible',
    synced_at        = sqlc.arg(now),
    updated_at       = sqlc.arg(now)
WHERE id = sqlc.arg(id)
  AND status IN ('PUSHED', 'PAYMENT_FAILED')
RETURNING *;


-- name: ApplyProviderVoid :one
-- Voided, or its draft deleted, in the provider.
UPDATE instance_invoice
SET status          = 'VOID',
    voided_at       = sqlc.arg(voided_at),
    voided_by_id    = NULL,
    void_reason     = sqlc.arg(void_reason),
    provider_status = sqlc.narg(provider_status),
    next_push_at    = NULL,
    synced_at       = sqlc.arg(now),
    updated_at      = sqlc.arg(now)
WHERE id = sqlc.arg(id)
  AND status IN ('DRAFT', 'PUSH_FAILED', 'PUSHED', 'PAYMENT_FAILED', 'UNCOLLECTIBLE')
RETURNING *;


-- name: TouchProviderInvoice :exec
-- A read that changed nothing Kaiten mirrors.
UPDATE instance_invoice
SET synced_at  = sqlc.arg(now),
    updated_at = sqlc.arg(now)
WHERE id = sqlc.arg(id);


-- name: GetInvoiceByExternalID :one
SELECT *
FROM instance_invoice
WHERE organization_id = sqlc.arg(organization_id)
  AND provider_kind = sqlc.arg(provider_kind)
  AND external_invoice_id = sqlc.arg(external_invoice_id);


-- name: ListOpenProviderInvoices :many
-- What the daily sweep reads by id: issued and not settled, awaiting
-- finalization in review mode, or finalized but not reconciled yet.
SELECT *
FROM instance_invoice
WHERE organization_id = sqlc.arg(organization_id)
  AND provider_kind = sqlc.arg(provider_kind)
  AND external_invoice_id IS NOT NULL
  AND (status IN ('PUSHED', 'PAYMENT_FAILED')
    OR (status = 'DRAFT' AND next_push_at IS NULL)
    OR (reconciliation_status IS NULL AND status NOT IN ('DRAFT', 'PUSH_FAILED', 'VOID')))
ORDER BY synced_at NULLS FIRST, id
LIMIT sqlc.arg(batch);


-- name: ListSyncTargets :many
-- The (organization, provider) pairs sync visits: those with a provider
-- invoice still open, a sync state already, or the provider's connector
-- activated -- so that a setup completed for a customer, or an anonymous
-- checkout, with no invoice yet converges within one interval (Δ4.11).
SELECT DISTINCT i.organization_id, i.provider_kind
FROM instance_invoice i
WHERE i.provider_kind <> 'NOOP'
  AND i.external_invoice_id IS NOT NULL
  AND (i.status IN ('PUSHED', 'PAYMENT_FAILED', 'DRAFT') OR i.reconciliation_status IS NULL)
UNION
SELECT s.organization_id, s.provider_kind
FROM billing_sync_state s
UNION
SELECT oc.organization_id,
       ((sqlc.arg(provider_kinds)::text[])[array_position(sqlc.arg(connector_names)::text[], oc.connector_name)])::billing_provider_kind
FROM organization_connector oc
WHERE oc.connector_name = ANY (sqlc.arg(connector_names)::text[]);


-- name: GetSyncState :one
SELECT *
FROM billing_sync_state
WHERE organization_id = sqlc.arg(organization_id)
  AND provider_kind = sqlc.arg(provider_kind);


-- name: SaveSyncState :exec
-- A pass that succeeded is also the last successful one (V31-11); any other
-- keeps the one before.
INSERT INTO billing_sync_state (organization_id, provider_kind, cursor, cursor_created_at, last_synced_at,
                                last_sync_status, last_sync_error, consecutive_failures, last_full_sweep_at,
                                last_successful_sync_at)
VALUES (sqlc.arg(organization_id), sqlc.arg(provider_kind), sqlc.narg(cursor), sqlc.narg(cursor_created_at),
        sqlc.arg(last_synced_at), sqlc.arg(last_sync_status), sqlc.narg(last_sync_error),
        sqlc.arg(consecutive_failures), sqlc.narg(last_full_sweep_at),
        CASE WHEN sqlc.arg(last_sync_status)::billing_sync_status = 'SUCCESS' THEN sqlc.arg(last_synced_at)::timestamp(3) END)
ON CONFLICT (organization_id, provider_kind) DO UPDATE
  SET cursor               = EXCLUDED.cursor,
      cursor_created_at    = EXCLUDED.cursor_created_at,
      last_synced_at       = EXCLUDED.last_synced_at,
      last_sync_status     = EXCLUDED.last_sync_status,
      last_successful_sync_at = CASE
                                  WHEN EXCLUDED.last_sync_status = 'SUCCESS' THEN EXCLUDED.last_synced_at
                                  ELSE billing_sync_state.last_successful_sync_at
                                END,
      last_sync_error      = EXCLUDED.last_sync_error,
      consecutive_failures = EXCLUDED.consecutive_failures,
      last_full_sweep_at   = EXCLUDED.last_full_sweep_at,
      updated_at           = CURRENT_TIMESTAMP;


-- name: GetCustomerBilling :one
SELECT *
FROM customer_billing
WHERE organization_id = sqlc.arg(organization_id)
  AND customer_id = sqlc.arg(customer_id)
  AND provider_kind = sqlc.arg(provider_kind);


-- name: UpsertCustomerBilling :exec
INSERT INTO customer_billing (customer_id, organization_id, provider_kind, external_customer_id, web_url, synced_at)
VALUES (sqlc.arg(customer_id), sqlc.arg(organization_id), sqlc.arg(provider_kind), sqlc.arg(external_customer_id),
        sqlc.narg(web_url), sqlc.arg(now))
ON CONFLICT (customer_id, provider_kind) DO UPDATE
  SET external_customer_id = EXCLUDED.external_customer_id,
      web_url              = EXCLUDED.web_url,
      synced_at            = EXCLUDED.synced_at,
      last_error           = NULL,
      updated_at           = CURRENT_TIMESTAMP,
      -- A customer re-created in the provider has none of the old one's
      -- payment methods.
      default_payment_method_id  = CASE WHEN customer_billing.external_customer_id = EXCLUDED.external_customer_id
                                        THEN customer_billing.default_payment_method_id END,
      payment_method_brand       = CASE WHEN customer_billing.external_customer_id = EXCLUDED.external_customer_id
                                        THEN customer_billing.payment_method_brand END,
      payment_method_last4       = CASE WHEN customer_billing.external_customer_id = EXCLUDED.external_customer_id
                                        THEN customer_billing.payment_method_last4 END,
      payment_method_exp_month   = CASE WHEN customer_billing.external_customer_id = EXCLUDED.external_customer_id
                                        THEN customer_billing.payment_method_exp_month END,
      payment_method_exp_year    = CASE WHEN customer_billing.external_customer_id = EXCLUDED.external_customer_id
                                        THEN customer_billing.payment_method_exp_year END,
      payment_method_attached_at = CASE WHEN customer_billing.external_customer_id = EXCLUDED.external_customer_id
                                        THEN customer_billing.payment_method_attached_at END,
      payment_method_status      = CASE WHEN customer_billing.external_customer_id = EXCLUDED.external_customer_id
                                        THEN customer_billing.payment_method_status ELSE 'NONE' END;


-- name: CountOpenProviderInvoicesOfCustomer :one
-- Invoices that still reference a provider customer: in push with its id, or
-- issued there and unsettled. While any does, a customer deleted in the
-- provider is not re-created (§12.1 rule 6).
SELECT count(*)::bigint
FROM instance_invoice
WHERE organization_id = sqlc.arg(organization_id)
  AND provider_kind = sqlc.arg(provider_kind)
  AND external_customer_id = sqlc.arg(external_customer_id)::text
  AND status IN ('DRAFT', 'PUSH_FAILED', 'PUSHED', 'PAYMENT_FAILED');


-- name: SetSubscriptionProvider :one
UPDATE instance_billing
SET provider_kind = sqlc.arg(provider_kind),
    updated_by_id = sqlc.arg(user_id),
    updated_at    = sqlc.arg(now)
WHERE id = sqlc.arg(id)
RETURNING *;


-- name: OpenInvoicesOfSubscription :many
-- The subscription's invoices still open, as the switch's answer lists them.
SELECT id, status, provider_kind
FROM instance_invoice
WHERE instance_billing_id = sqlc.arg(instance_billing_id)
  AND status IN ('DRAFT', 'PUSH_FAILED', 'MANUAL', 'PUSHED', 'PAYMENT_FAILED')
ORDER BY created_at;


-- name: BillingHealth :one
-- The health section, computed at read time (§19.3). The close backlog is net
-- of the close grace, like the gauge: a period is due once its grace passed.
SELECT
  (SELECT count(*) FROM instance_billing b
    WHERE b.organization_id = sqlc.arg(organization_id) AND b.status IN ('TRIAL', 'ACTIVE', 'PAST_DUE')
      AND b.current_period_end <= sqlc.arg(close_before)::timestamp)::bigint AS close_backlog,
  (SELECT min(b.current_period_end) FROM instance_billing b
    WHERE b.organization_id = sqlc.arg(organization_id) AND b.status IN ('TRIAL', 'ACTIVE', 'PAST_DUE')
      AND b.current_period_end <= sqlc.arg(close_before)::timestamp)::timestamp AS oldest_due_at,
  (SELECT count(*) FROM instance_invoice i
    WHERE i.organization_id = sqlc.arg(organization_id) AND i.hold_reason IS NOT NULL)::bigint AS held,
  (SELECT count(*) FROM instance_invoice i
    WHERE i.organization_id = sqlc.arg(organization_id) AND i.hold_reason = 'LEDGER_SEQUENCE_GAP')::bigint AS held_sequence_gap,
  (SELECT count(*) FROM instance_invoice i
    WHERE i.organization_id = sqlc.arg(organization_id) AND i.hold_reason = 'LEDGER_CHAIN_BREAK')::bigint AS held_chain_break,
  (SELECT count(*) FROM instance_invoice i
    WHERE i.organization_id = sqlc.arg(organization_id) AND i.hold_reason = 'LEDGER_COUNTER_MISMATCH')::bigint AS held_counter_mismatch,
  (SELECT count(*) FROM instance_invoice i
    WHERE i.organization_id = sqlc.arg(organization_id) AND i.hold_reason = 'PROVIDER_ITEM_LIMIT')::bigint AS held_provider_item_limit,
  (SELECT count(*) FROM instance_invoice i
    WHERE i.organization_id = sqlc.arg(organization_id) AND i.status = 'PUSH_FAILED'
      AND i.push_attempts >= sqlc.arg(alert_after_attempts)::integer)::bigint AS push_failures,
  (SELECT min(i.updated_at) FROM instance_invoice i
    WHERE i.organization_id = sqlc.arg(organization_id) AND i.status = 'PUSH_FAILED'
      AND i.push_attempts >= sqlc.arg(alert_after_attempts)::integer)::timestamp AS oldest_push_failure_at,
  (SELECT count(*) FROM instance_invoice i
    WHERE i.organization_id = sqlc.arg(organization_id) AND i.reconciliation_status = 'MISMATCH'
      AND i.reconciled_at > sqlc.arg(now)::timestamp - interval '30 days')::bigint AS reconciliation_mismatches,
  (SELECT count(*) FROM instance_billing b
    WHERE b.organization_id = sqlc.arg(organization_id) AND b.status = 'PAST_DUE')::bigint AS past_due,
  (SELECT count(*) FROM instance_invoice i
    WHERE i.organization_id = sqlc.arg(organization_id) AND i.status IN ('MANUAL', 'PUSHED', 'PAYMENT_FAILED')
      AND (CASE WHEN i.collection_method = 'CHARGE_AUTOMATICALLY'
              THEN (i.status = 'PAYMENT_FAILED' AND i.last_payment_error IS DISTINCT FROM 'authentication_required')
                OR i.issued_at < sqlc.arg(auto_collection_before)::timestamp
              ELSE i.due_at < sqlc.arg(now)::timestamp END))::bigint AS overdue,
  (SELECT count(*) FROM instance_invoice i
    WHERE i.organization_id = sqlc.arg(organization_id) AND i.handoff_status = 'PENDING')::bigint AS handoff_pending,
  (SELECT min(i.issued_at) FROM instance_invoice i
    WHERE i.organization_id = sqlc.arg(organization_id) AND i.handoff_status = 'PENDING')::timestamp AS oldest_pending_issued_at,
  (SELECT count(*) FROM instance_invoice i
    WHERE i.organization_id = sqlc.arg(organization_id)
      AND i.handoff_reclaimed_at > sqlc.arg(now)::timestamp - interval '24 hours')::bigint AS handoff_reclaimed_last_24h,
  (SELECT count(*) FROM customer_billing c
    WHERE c.organization_id = sqlc.arg(organization_id) AND c.payment_method_status = 'ACTIVE'
      AND c.payment_method_exp_year IS NOT NULL AND c.payment_method_exp_month IS NOT NULL
      AND make_date(c.payment_method_exp_year, c.payment_method_exp_month, 1) + interval '1 month' > sqlc.arg(now)::timestamp
      AND make_date(c.payment_method_exp_year, c.payment_method_exp_month, 1) + interval '1 month'
          <= sqlc.arg(now)::timestamp + interval '30 days')::bigint AS payment_methods_expiring_30d;


-- name: ListSyncStates :many
SELECT *
FROM billing_sync_state
WHERE organization_id = sqlc.arg(organization_id)
ORDER BY provider_kind;


-- name: CountProviderRouting :one
-- What still routes to a provider in an organization: the subscriptions not
-- canceled that invoice through it, and its invoices not settled yet. A
-- provider's connector cannot be disconnected under either.
SELECT
  (SELECT count(*) FROM instance_billing ib
    WHERE ib.organization_id = sqlc.arg(organization_id)
      AND ib.provider_kind = sqlc.arg(provider_kind)
      AND ib.status <> 'CANCELED')::bigint AS active_subscriptions,
  (SELECT count(*) FROM instance_invoice i
    WHERE i.organization_id = sqlc.arg(organization_id)
      AND i.provider_kind = sqlc.arg(provider_kind)
      AND i.status IN ('DRAFT', 'PUSHED', 'PUSH_FAILED', 'PAYMENT_FAILED'))::bigint AS open_invoices;


-- name: GetAnyCustomerBillingID :one
-- One customer the organization already maps in a provider: a new key must
-- reach the account it lives in.
SELECT cb.external_customer_id
FROM customer_billing cb
WHERE cb.organization_id = sqlc.arg(organization_id)
  AND cb.provider_kind = sqlc.arg(provider_kind)
ORDER BY cb.created_at
LIMIT 1;



-- name: MarkChargeUnknown :one
-- A charge whose outcome is unknown (the provider did not answer): the
-- invoice stays PUSHED and the charge is retried, under the same key, after a
-- backoff. It counts as a push attempt, so the backoff and the alert apply.
UPDATE instance_invoice
SET push_attempts   = push_attempts + 1,
    last_push_error = sqlc.arg(last_push_error),
    next_push_at    = sqlc.arg(next_push_at),
    updated_at      = sqlc.arg(now)
WHERE id = sqlc.arg(id)
  AND status = 'PUSHED'
  AND collection_method = 'CHARGE_AUTOMATICALLY'
RETURNING *;


-- name: ApplyPaymentFailed :one
-- An automatic charge refused (declined, expired, nothing to charge) or
-- awaiting the customer's authentication: the provider keeps the invoice open,
-- the customer pays on its hosted page or the provider retries.
UPDATE instance_invoice
SET status             = 'PAYMENT_FAILED',
    payment_failed_at  = sqlc.arg(failed_at),
    last_payment_error = sqlc.arg(last_payment_error),
    provider_status    = 'open',
    next_push_at       = NULL,
    synced_at          = sqlc.arg(now),
    updated_at         = sqlc.arg(now)
WHERE id = sqlc.arg(id)
  AND status = 'PUSHED'
RETURNING *;


-- name: SetPaymentMethod :one
-- The labels of the customer's default payment method in a provider, as the
-- provider reports them. Never card data.
UPDATE customer_billing
SET default_payment_method_id  = sqlc.arg(payment_method_id),
    payment_method_brand       = sqlc.narg(brand),
    payment_method_last4       = sqlc.narg(last4),
    payment_method_exp_month   = sqlc.narg(exp_month),
    payment_method_exp_year    = sqlc.narg(exp_year),
    payment_method_status      = 'ACTIVE',
    payment_method_attached_at = CASE WHEN default_payment_method_id IS DISTINCT FROM sqlc.arg(payment_method_id)
                                        OR payment_method_attached_at IS NULL
                                      THEN sqlc.arg(now)::timestamp ELSE payment_method_attached_at END,
    synced_at                  = sqlc.arg(now),
    updated_at                 = sqlc.arg(now)
WHERE organization_id = sqlc.arg(organization_id)
  AND customer_id = sqlc.arg(customer_id)
  AND provider_kind = sqlc.arg(provider_kind)
RETURNING *;


-- name: ClearPaymentMethod :one
UPDATE customer_billing
SET default_payment_method_id  = NULL,
    payment_method_brand       = NULL,
    payment_method_last4       = NULL,
    payment_method_exp_month   = NULL,
    payment_method_exp_year    = NULL,
    payment_method_status      = 'NONE',
    payment_method_attached_at = NULL,
    synced_at                  = sqlc.arg(now),
    updated_at                 = sqlc.arg(now)
WHERE organization_id = sqlc.arg(organization_id)
  AND customer_id = sqlc.arg(customer_id)
  AND provider_kind = sqlc.arg(provider_kind)
RETURNING *;


-- name: MarkPaymentMethodStatus :exec
-- A charge told the payment method is no longer usable (EXPIRED, FAILED).
UPDATE customer_billing
SET payment_method_status = sqlc.arg(status),
    updated_at            = sqlc.arg(now)
WHERE organization_id = sqlc.arg(organization_id)
  AND customer_id = sqlc.arg(customer_id)
  AND provider_kind = sqlc.arg(provider_kind)
  AND payment_method_status <> 'NONE';


-- name: GetCustomerBillingByExternalID :one
SELECT *
FROM customer_billing
WHERE organization_id = sqlc.arg(organization_id)
  AND provider_kind = sqlc.arg(provider_kind)
  AND external_customer_id = sqlc.arg(external_customer_id);


-- name: GetBillingCustomerBySlug :one
SELECT c.id, c.slug, c.name, c.billing_email
FROM customer c
WHERE c.organization_id = sqlc.arg(organization_id)
  AND c.slug = sqlc.arg(slug);


-- name: ListCustomerBilling :many
-- A customer's side in each provider, with its payment-method labels.
SELECT *
FROM customer_billing
WHERE organization_id = sqlc.arg(organization_id)
  AND customer_id = sqlc.arg(customer_id)
ORDER BY provider_kind;


-- name: GetLiveSubscriptionCurrency :one
-- The currency of a live subscription of the customer: what a payment
-- method saved for it is set up in.
SELECT ib.currency::text AS currency
FROM instance_billing ib
WHERE ib.organization_id = sqlc.arg(organization_id)
  AND ib.customer_id = sqlc.arg(customer_id)
  AND ib.status <> 'CANCELED'
ORDER BY ib.created_at
LIMIT 1;


-- name: CountAutomaticCollection :one
-- The live subscriptions of a customer, in a provider, whose invoices it
-- charges: their effective collection method is CHARGE_AUTOMATICALLY, their
-- own or the organization's default.
SELECT count(*)::bigint AS subscriptions
FROM instance_billing ib
LEFT JOIN organization_billing_settings s ON s.organization_id = ib.organization_id
WHERE ib.organization_id = sqlc.arg(organization_id)
  AND ib.customer_id = sqlc.arg(customer_id)
  AND ib.provider_kind = sqlc.arg(provider_kind)
  AND ib.status <> 'CANCELED'
  AND coalesce(ib.collection_method, s.default_collection_method, 'SEND_INVOICE') = 'CHARGE_AUTOMATICALLY';


-- name: ListExpiringPaymentMethods :many
-- The ACTIVE payment methods whose expiry month ends 30 days after day:
-- announced once, on that day.
SELECT cb.*, c.slug AS customer_slug
FROM customer_billing cb
JOIN customer c ON c.id = cb.customer_id AND c.organization_id = cb.organization_id
WHERE cb.payment_method_status = 'ACTIVE'
  AND cb.payment_method_exp_year IS NOT NULL
  AND cb.payment_method_exp_month IS NOT NULL
  AND (make_date(cb.payment_method_exp_year, cb.payment_method_exp_month, 1) + interval '1 month' - interval '1 day')::date
      - 30 = sqlc.arg(day)::date;


-- name: ExpirePaymentMethods :execrows
-- ACTIVE payment methods past the last day of their expiry month: EXPIRED,
-- with no event.
UPDATE customer_billing cb
SET payment_method_status = 'EXPIRED',
    updated_at            = sqlc.arg(now)
WHERE cb.payment_method_status = 'ACTIVE'
  AND cb.payment_method_exp_year IS NOT NULL
  AND cb.payment_method_exp_month IS NOT NULL
  AND make_date(cb.payment_method_exp_year, cb.payment_method_exp_month, 1) + interval '1 month' <= sqlc.arg(day)::date;


-- name: AwaitChargeOutcome :execrows
-- A charge the provider accepted with no outcome yet (processing): out of the
-- push queue, PUSHED, until sync learns it paid or refused (§12.6).
UPDATE instance_invoice
SET next_push_at = NULL,
    updated_at   = sqlc.arg(now)
WHERE id = sqlc.arg(id)
  AND status = 'PUSHED';
