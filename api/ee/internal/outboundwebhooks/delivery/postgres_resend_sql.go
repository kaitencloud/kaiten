package delivery

// Replay and owner admission compare the same immutable snapshot. Request ID
// identifies the row, but supplies no actor, alias or target authority.
const resendSnapshotSQL = `organization_id = $2 AND actor_id = $3
       AND request_endpoint = $4 AND request_message = $5
       AND vendor_organization_id = $6 AND instance_id = $7 AND deployment_id = $8
       AND entitlement_id = $9 AND provider_app = $10 AND endpoint_id = $11 AND message_id = $12`

const findResendSQL = `
SELECT ` + resendSnapshotSQL + `, phase, outcome
FROM kaiten_ee_delivery.resend_attempt
WHERE request_id = $1`

// No actor, binding or generation in the canonical scope. Also block the old
// request alias pair in its tenant if the resolver's mapping has changed.
const resendPendingSQL = `outcome IN ('', 'held')`

const pendingResendSQL = `
SELECT EXISTS (
    SELECT 1 FROM kaiten_ee_delivery.resend_legacy_hold AS h
    WHERE h.provider_app = $1 AND h.endpoint_id = $2 AND h.message_id = $3
) OR EXISTS (
    SELECT 1 FROM kaiten_ee_delivery.resend_attempt AS a
    WHERE a.` + resendPendingSQL + `
      AND ((a.provider_app = $1 AND a.endpoint_id = $2 AND a.message_id = $3)
        OR (a.organization_id = $4 AND a.request_endpoint = $5 AND a.request_message = $6))
)`

const admitResendSQL = `
SELECT EXISTS (
    SELECT 1 FROM kaiten_ee_delivery.resend_admission
    WHERE request_id = $1 AND ` + resendSnapshotSQL + `
      AND writer_generation = $13
)`

const reserveResendSQL = `
UPDATE kaiten_ee_delivery.resend_budget
SET reserved_rows = reserved_rows + 1
WHERE singleton AND reserved_rows < max_rows`

const insertResendSQL = `
INSERT INTO kaiten_ee_delivery.resend_attempt (
    request_id, organization_id, actor_id, request_endpoint, request_message,
    vendor_organization_id, instance_id, deployment_id, entitlement_id, provider_app, endpoint_id, message_id,
    writer_generation, attempt_id
) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
ON CONFLICT DO NOTHING
RETURNING attempt_id`

const beginResendSQL = `
UPDATE kaiten_ee_delivery.resend_attempt AS a
SET phase = 'intent', intent_at = statement_timestamp()
WHERE attempt_id = $1 AND writer_generation = $2 AND phase = 'claimed' AND outcome = ''
  AND NOT EXISTS (
      SELECT 1 FROM kaiten_ee_delivery.resend_legacy_hold AS h
      WHERE h.provider_app = a.provider_app AND h.endpoint_id = a.endpoint_id AND h.message_id = a.message_id
  )`

const finishResendSQL = `
UPDATE kaiten_ee_delivery.resend_attempt
SET outcome = $4, finished_at = statement_timestamp()
WHERE attempt_id = $1 AND writer_generation = $2 AND phase = $3 AND outcome = ''`
