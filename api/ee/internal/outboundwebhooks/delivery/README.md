# Durable webhook journals (not wired)

These are the local initial-send and manual-resend slices of plan §8. There
is no registered callback or concrete KbK/Svix effect. The [additive SaaS DDL](../../database/history/README.md)
is unregistered. No startup or migration command activates this code.

## Initial send

- The dedicated pgx pool uses the SaaS store only. Each operation checks the
  configured DB name, installation/store UUID and evidence-key fingerprint
  against the owner-provisioned control row. The runtime pool has no DDL role.
  Unqualified relations and Core's ambient UoW are not used. Sessions request
  PostgreSQL synchronous commit; failover and durable-storage guarantees must
  still be verified separately.
- Dedup uses the original `(org, source, message_id)`. The CDC adapter must
  pass the verbatim canonical UUID text and unchanged message ID, after
  authenticating the CDC record and resolving the tenant/installation binding.
  Legacy markers are checked in `public.inbox_events`: legacy processed does
  not mean sent. Verify the actual legacy schema, full unique key, exact
  comparison semantics and stored identity before enabling; no search-path
  fallback or alternate schema is supported here.
- With no existing attempt or inbox marker, new work requires both an open
  generation matching trusted server configuration and a positive `new_work`
  row from the separate fence owner for that exact key, generation and full
  provider/entitlement binding. The payload and callback cannot set or attest
  a generation. There is no default grant, backfill or membership writer in
  this patch. The owner may admit only from positive, independently verified
  CDC generation or never-started evidence, not absence of a row or elapsed
  time. Row provisioning/capacity is a gate, not an implemented admission
  service. Old writers **must** be fenced and drained first; the legacy inbox
  is not a fence and setting the control generation is not an external-call
  kill switch after intent commit. Admission is immutable for an open
  generation; pause and drain effects before withdrawing admissions or
  changing generations. Closing admission bars new intents, but an exact
  previous-generation intent can still record a proved outcome without
  authorizing another effect.
- Claim/budget, each intent, and finish use short, separate transactions. Only
  the committed insert winner receives the stable attempt UUID. Matching
  committed outcomes dedup; different evidence or bindings, active claims,
  failed commits, stale generation and missing admissions fail closed. There
  is no timeout takeover. Use the attempt UUID plus effect as the stable
  provider reference. Finish compares the exact predecessor phase and saved
  debit result. Delivered and suppressed commit with the legacy inbox marker;
  holds are journal-only. If the worker cannot confirm the send-intent write
  after a known debit, it tries to retain that debit as a hold; it never sends
  or repeats the charge. Finish gets one short bounded commit attempt even
  after request cancellation. A crash or failed commit can still leave an
  active intent: no automatic replay, refund or success is inferred from it.
- Active/held evidence is credential-free event data only (not headers,
  transport credentials or error strings), limited to 256 KiB per envelope.
  AES-256-GCM seals those bytes before SQL with the attempt UUID as associated
  data; a keyed digest permits exact-envelope dedup after terminal finish
  clears the ciphertext. One locked control row reserves configured rows and
  encrypted bytes up front, including GCM overhead; reservations are never
  recycled by the worker. These bounds cover accumulated attempt reservations,
  not physical DB/WAL/backup usage or production capacity. Exhaustion fails
  closed; it does not delete evidence or acknowledge work.

Before any preparation or activation, review legacy catalog/history and
credentials, separately provision the fence owner and column-scoped runtime
role (control pin/admission reads, updates to reservation counters only;
no ownership, admission changes, truncation or deletion), and set reviewed
storage budgets. Keep the random evidence key separate from the DB, backups
and telemetry; review who may decrypt and how to manage key lifetime/access,
including the GCM nonce-use bound. No rotation or recovery facility is shipped.
Prove SQL behavior with real PostgreSQL, typed provider/readback contracts,
legacy-writer exclusion, held/unknown outcome ownership, and split then
unified transport retention, pause/backpressure and rollback. Neither journal
implements reconciliation/disposal or retention. Tests here do not connect to
PostgreSQL or a provider and establish no broker retention guarantee.

## Initial Svix transport

The sender is scoped to the retained installation binding, environment key
fingerprint and tenant UUID app UID. It requires the worker's one-use admission
for this exact attempt and evidence, after committing the send intent and
refreshing KbK authority. The request keeps the legacy event ID, type and
`name/type/data` payload, with only known Core audit and trace metadata from
the outbox row. Arbitrary transport headers and baggage are not forwarded.
A nonmatching or lost result remains held; this transport does not retry or
refund. No production provider registry, metering driver or Dapr consumer
selects the sender yet. Transport tests use a fake HTTP client.

## Manual resend

[Candidate 00005](../../database/history/preparation/00005_create_webhook_resend_journal.sql)
is a separate additive extension of unregistered candidate 00004, not part of
the embedded legacy history. Manual resend uses the same dedicated SaaS pool,
store/key pin and control-row lock. It never writes the initial-send inbox or
meters usage. Authentication, exact target resolution, provider history/payload
checks and just-in-time authority remain responsibilities of the caller and
Resender, not the journal.

- A request UUID is unique within the store. It snapshots the authenticated
  tenant and actor, the exact request endpoint/message aliases, and the full
  canonical target (provider app, endpoint, message and authorization binding).
  An exact authorized replay returns only the recorded outcome, even with the
  fence closed. A changed actor, tenant, alias or binding is not replay
  authority. Independently of request identity, an unfinished or held attempt
  blocks new requests on the same canonical delivery across actors, tenants and
  generations. A pending attempt also pins the exact alias pair within its
  tenant. Canonical provider IDs must retain their meanings across both deployment
  shapes; a mapping or provider namespace change needs explicit reconciliation.
- Empty journals, new client UUIDs, quiet periods and free budget do not prove
  a legacy resend never started. An effect claim needs an open pinned
  generation, no pending scope and a positive owner-only attestation for the
  exact request snapshot and generation. A canonical owner-held legacy scope
  blocks new attempts even if an admission exists; a keyless call must not be
  assigned a synthetic request identity. If the possibly attempted set cannot
  be safely held or reconciled, keep the writer closed.
- A separate, owner-reviewed resend row budget must be present before a new
  attempt can commit. The locked transaction reserves one bounded metadata row
  and inserts the attempt atomically; only the committed winner gets its
  stable UUID. No payloads, credentials or provider error text are stored. The
  runtime never recycles reservations. Attestations, legacy holds, metadata
  privacy, indexes, physical disk/WAL and retention time need separate limits
  and monitoring; the attempt budget does not cover those obligations.
- Only a confirmed commit of the exact current generation's claimed-to-intent
  transition permits the one provider request, still subject to fresh human
  and KbK admission. A finish from the original generation can record an exact
  prior result after gate closure; the update compares attempt, generation,
  phase and unfinished state. A lookup, input failure or authority denial
  cannot become provider acceptance. Confirmed provider refusals (including
  429 where applicable) are not ambiguous success. An unknown effect stays
  pending or held. An unconfirmed COMMIT never grants an effect or reports
  success; an exact retry can read a result that did commit. Nothing polls,
  takes over, retries a provider action, debits, or frees a scope on a timer.

Before activation, fence and drain **all** legacy resend entrypoints and writers,
including retries and restarts, and prove no old provider effect can start.
Preserve confirmed legacy outcomes and review actual provider readback for
ambiguous attempts, including keyless/browser retries. An owner must attest
truly new or proved never-started work and durably hold unresolved scopes, not
infer eligibility from an empty journal. No attestation or hold writer is shipped.
Provision separate owner and narrow runtime grants (the shared store pin/lock,
read the resend register, insert attempts and update only intent/finish columns
and the resend reservation counter). Admissions are immutable while their
generation is open. Coordinate owner transitions under the control lock and
drain effect owners before changing generations or mappings. Closing SQL
admission cannot recall a committed intent. The exact old-generation pin is needed
for in-flight completions; held reconciliation needs a separately reviewed,
audited disposition with provider evidence, not another claim or replay.

Still required: explicit prepared-state preflight and grants review; installed
PostgreSQL concurrency, commit/failover and capacity proofs; provider/KbK and
human endpoint binding review; compatible keyed-client rollout and keyless
sunset; reconciliation, privacy/retention and incident ownership; independently
proved split drain/retention and certified rollback before unified handoff.
The existing initial-send summary does not establish resend readiness.
