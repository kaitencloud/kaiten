# SaaS handlers in Cloud

This is the SaaS code that runs inside the Cloud `kaiten-api`, not a deprecated copy of it. It was imported from `kaitencloud/saas-api@4c3141d9fb43702b5a1afaaf91e0b640ec9305d5`. Keep the original routes, provider identities, and database history. The Community edition does not build these packages.

Core owns process lifecycle and Dapr ingestion. The Cloud runtime supplies the SaaS consumer to Core's dispatcher, reuses Core authorization and demo ports for the same fleet, and opens the existing dedicated SaaS database. Ports are in-process interfaces for same-deployment operations; external provider requests and calls from a fleet to its separate control plane still use the network.

Keep `kaiten-api --serve-retained-saas` as the explicit split rollback command while existing deployments need it. Only that entrypoint constructs the split authorization and demo HTTP adapters and starts a separate Dapr callback. Neither serving mode runs schema migrations.

## Webhook idempotency and unresolved delivery

Unified and retained split mode always use the same webhook delivery handler.
Remove `svix.idempotent_billing` from custom YAML; the old environment variable
no longer controls delivery. Webhook delivery requires a KbK usage authority
that honors and echoes keyed usage reports.

Svix owns request deduplication: Kaiten sends the outbox event ID as `eventId`
(unique in the Svix application) and a stable `Idempotency-Key` derived from
the tenant and event ID. [Svix reuses a successful POST response](https://docs.svix.com/idempotency)
for the same token and key for up to 12 hours; this does not make delivery to
subscribers exactly-once. A separate stable key deduplicates the KbK debit.

Attempts have a five-second budget. Kaiten does not automatically refund or
mark an unresolved send done, and does not automatically send unprocessed
events at least 12 hours old, even on their first attempt. Verify in both
serving modes that the existing queue is bound to `kaiten.events.dlq`; the
queue retains exhausted retries, but does not resolve them.

1. Use approved read-only queue inspection to record the namespace, original
   queue, tenant/Svix application, outbox event ID, event type and timestamp.
   Keep the entry parked and do not copy customer payloads into the incident.
2. Correlate the delivery logs and the keyed debit in the correct KbK usage
   authority, using the original tenant and event ID. Look up Svix message
   metadata in the original application. A matching event ID and type confirms
   Svix accepted a message, **not** that a subscription received it. A conflict,
   missing message, or failed lookup alone does not prove it was never accepted.
3. Give the delivery and billing owners the identifiers, provider evidence,
   and confirmed or unknown debit disposition. Leave unknown cases parked.
   The v3 inbox is not a reconciliation journal; this release has no supported
   operation that safely settles an ambiguous debit and delivery together. Do
   not modify the inbox, refund, discard, bulk replay, or switch to unkeyed
   delivery to clear the queue. Get owner sign-off on this limitation before
   promoting beyond NPD.

The retry and split fallback tests use a shared inbox and provider fixtures.
They do not qualify an installed broker handoff. Never hand unresolved work
across the keyed/unkeyed boundary; follow the
[retained cutover gate](../../rehearsal/npd/retained.md#handoff-and-reverse-handoff).
