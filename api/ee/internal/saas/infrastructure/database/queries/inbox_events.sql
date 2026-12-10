-- name: IsInboxEventProcessed :one
-- Reports whether (organization_id, source, message_id) has already been
-- recorded as processed. Consumers check this before doing the work the
-- message describes, and only record it afterwards: recording it first turns
-- any crash or failed downstream call in between into a silent loss, because
-- the redelivery then reads its own row and skips the message as a duplicate.
SELECT EXISTS (
  SELECT 1
  FROM inbox_events
  WHERE organization_id = sqlc.arg(organization_id)
    AND source = sqlc.arg(source)
    AND message_id = sqlc.arg(message_id)
);

-- name: MarkInboxEventProcessed :one
-- Records that (organization_id, source, message_id) has been processed, once
-- the work it describes is done. Returns the new row's id, or no row
-- (pgx.ErrNoRows) if a concurrent delivery recorded it first - harmless, since
-- both consumers of this feed are idempotent and the work is already done.
INSERT INTO inbox_events (organization_id, source, message_id)
VALUES (sqlc.arg(organization_id), sqlc.arg(source), sqlc.arg(message_id))
ON CONFLICT (organization_id, source, message_id) DO NOTHING
RETURNING id;
