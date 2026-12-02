package delivery

const lockControlSQL = `SELECT COALESCE(writer_generation = $4, false)
FROM kaiten_ee_delivery.control
WHERE singleton AND pg_catalog.current_database()::text = $1
  AND store_id = $2 AND evidence_key_tag = $3
FOR UPDATE`

const findAttemptSQL = `
SELECT vendor_organization_id = $4 AND instance_id = $5 AND deployment_id = $6
       AND entitlement_id = $7 AND provider_app = $8 AND evidence_tag = $9,
       state
FROM kaiten_ee_delivery.attempt
WHERE organization_id = $1 AND source = $2 AND message_id = $3`

const legacyProcessedSQL = `
SELECT EXISTS (
    SELECT 1 FROM public.inbox_events
    WHERE organization_id = $1 AND source = $2 AND message_id = $3
)`

const admitSQL = `
SELECT EXISTS (
    SELECT 1 FROM kaiten_ee_delivery.new_work
    WHERE organization_id = $1 AND source = $2 AND message_id = $3
      AND vendor_organization_id = $4 AND instance_id = $5 AND deployment_id = $6
      AND entitlement_id = $7 AND provider_app = $8 AND writer_generation = $9
)`

// Reservations are never recycled by delivery. Clearing the ciphertext on a
// terminal finish does not invalidate the upper bound or admit more work.
const reserveSQL = `
UPDATE kaiten_ee_delivery.control
SET reserved_rows = reserved_rows + 1,
    reserved_evidence_bytes = reserved_evidence_bytes + $1
WHERE singleton AND reserved_rows < max_rows
  AND $1 <= max_evidence_bytes - reserved_evidence_bytes`

const insertAttemptSQL = `
INSERT INTO kaiten_ee_delivery.attempt (
    organization_id, source, message_id,
    vendor_organization_id, instance_id, deployment_id, entitlement_id, provider_app,
    evidence_tag, writer_generation, attempt_id, sealed_envelope
) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
ON CONFLICT (organization_id, source, message_id) DO NOTHING
RETURNING attempt_id`

// Neither intent may advance a row for which a legacy writer's marker has
// appeared. This is a contradiction check, not a fence against old writers.
const noInboxConflictSQL = `
  AND NOT EXISTS (
      SELECT 1 FROM public.inbox_events AS i
      WHERE i.organization_id = a.organization_id AND i.source = a.source AND i.message_id = a.message_id
  )`

const debitIntentSQL = `
UPDATE kaiten_ee_delivery.attempt AS a
SET state = 'debit_intent', debit_intent_at = statement_timestamp()
WHERE attempt_id = $1 AND writer_generation = $2 AND state = 'claimed' AND debit_result = ''` + noInboxConflictSQL

const sendIntentSQL = `
UPDATE kaiten_ee_delivery.attempt AS a
SET state = 'send_intent', send_intent_at = statement_timestamp(), debit_result = $3
WHERE attempt_id = $1 AND writer_generation = $2 AND state = 'debit_intent' AND debit_result = ''` + noInboxConflictSQL

const finishSQL = `
UPDATE kaiten_ee_delivery.attempt
SET state = $5, debit_result = $6, send_result = $7, reason = $8,
    finished_at = statement_timestamp(),
    sealed_envelope = CASE WHEN $5 = 'held' THEN sealed_envelope ELSE NULL END
WHERE attempt_id = $1 AND writer_generation = $2
  AND ((state = $3 AND debit_result = $4)
       OR ($8 = 'send_intent_unconfirmed' AND state = 'send_intent' AND debit_result = $6))
RETURNING organization_id, message_id`

const markProcessedSQL = `
INSERT INTO public.inbox_events (organization_id, source, message_id)
VALUES ($1, $2, $3)
ON CONFLICT (organization_id, source, message_id) DO NOTHING`
