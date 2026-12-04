# Instance AI credit usage

AI usage uses the existing entitlement-report route. `value.type = ai_usage`
is a write-only variant; read values remain number/boolean/object. A credit
pool is `NUMBER_AI_CREDIT` with SUM aggregation. Numeric append reports remain
available for adjustments/refunds; numeric set reports are refused.

## Entitlement definition, allowance and calculation

AI credits are not a separate balance product. The entitlement definition owns
its identity, credit units, SUM aggregation, reset cadence and warning threshold.
A licence version grants its numeric allowance and owns conversion rules for that
entitlement by model/request type. The organization model catalogue is shared;
optional USD supplier costs are not customer credit rates. Instances consume this
same entitlement through the effective allowance and shared accounting writer.

The three `type` fields have different jobs:

| Surface | Type | Meaning |
| --- | --- | --- |
| Entitlement definition and grant metadata | `NUMBER_AI_CREDIT` | A calculated numeric entitlement |
| Model-usage report input | `ai_usage` | Provider quantities for reserve/commit calculation |
| Grant allowance and usage read value | `number` | Numeric included/consumed credits |

For example, a licence grants `{ "type": "number", "value": 1000 }` to the
`ai-credits` entitlement. Its rule for `sushi-assistant` prices input tokens at
`0.001` credits and output tokens at `0.003`. A reserve estimates consumption:

```json
{
  "value": {
    "type": "ai_usage", "phase": "reserve", "transactionId": "inference-001",
    "model": "sushi-assistant", "requestType": "COMPLETION",
    "usage": { "inputTokens": 100, "outputTokens": 50 }
  }
}
```

Send the actual quantities to the same entitlement route with `phase: "commit"`
and `requestStatus: "SUCCESS"`, keeping that call identity. Identical phase/body
retries replay the original response; the resulting usage is a numeric credit
counter, not a new `ai_usage` read type. A `NOT_SENT` commit releases without a
charge. Numeric append reports remain explicit credit adjustments/refunds.

A commit may carry `vendorCost`, what the provider charged for the request in
USD, as an exact decimal string (up to twelve integer digits and twelve
decimals). It is evidence beside the charge and never changes the credits. A
reserve refuses it, and so does a `NOT_SENT` commit: a request that was never
sent cost nothing (422 `InvalidAiUsage`). It is part of the commit's body, so a
retried commit must repeat it byte for byte or the retry is another body under
the same `transactionId` (409 `TransactionIdReused`).

The `ai` block of each answer names the rule that priced the phase, `rule: {id,
specificity}`; it is absent when no rule applied.

Rules select one complete rate vector, not field-by-field inheritance from less
specific rules. The order is exact model/request, exact model/all requests, any
model/exact request, then any model/all requests. Blank cache-read/cache-write
rates fall back to the selected rule's input rate; explicit zero is free.

`grantedByLicense` describes only a direct licence allowance. Add-ons can grant a
pool while that flag is false; such instances can still use the version's rules.
`grantedByAddons` says whether that can happen: an add-on attaches to an
instance, never to a licence, and what ties it to a licence is compatibility,
declared per add-on version against a licence family
(`addon_compatible_license`). The flag is true when an add-on version
compatible with the licence's family grants the pool, whatever its lifecycle
state, since an instance that holds an archived version keeps its grant. It is
the same for every version of a family, and says nothing of what any instance
holds. GraphQL lists those grants as `License.addonGrants(entitlementSlug)`,
beside the licence's own in `License.entitlements`; like the add-on catalogue
it needs billing to be enabled and `read:addons`, which the flag does not.
Reservations are estimates, not locked quotes: rate/rule/model changes affect
pending commits because current configuration is resolved at commit.

## What an inference record explains

Rules are edited in place, so each `ai_inference` row keeps what explains its
own charge after the rule, the model or the licence has changed:

- `pricing` is the snapshot of the rule as it priced the phase: rule id,
  specificity (`EXACT_TYPED`, `EXACT_ALL`, `ANY_TYPED`, `ANY_ALL`), the rates,
  the minimum and maximum per request and the charge-on-error policy, in the
  rule's own decimal strings. A reserve writes the one its estimate used and the
  commit overwrites it with the one it charged with. It is NULL when no rule
  applied: an unauthorized operation has no price to explain.
- `license_id` is the licence version whose rules were considered, the one read
  under the pair's lock. No foreign key: the record outlives the licence.
- `warnings` are the warnings the phase that last wrote the row answered with,
  in the order answered.
- `report_seq` is the pair's report counter of the commit that charged: the link
  to its `usage_ledger` row on `(instance, entitlement, report_seq)`. It is NULL
  on reservations, releases and commits that charged nothing, which are not in
  the journal.
- `vendor_cost_reported` is the `vendorCost` of the commit.
  `vendor_cost_computed` applies the model's catalogue costs to the reported
  quantities, the per-request cost once, cache costs falling back to the input
  cost. It is NULL when the model is not in the catalogue or has no cost at all,
  when the request was never sent, and for a failed request (`PROVIDER_ERROR`,
  `CUSTOMER_ERROR`) that reports no quantity the catalogue can cost: nothing, or
  a duration alone, since the catalogue holds no per-second cost. NULL is
  unknown, never free.

Rows written before these columns existed have none of them, and empty warnings.

## Lifecycle and accounting

- `reserve` prices estimated usage and gates it against the maximum minus
  consumption and open, unexpired reservations. It writes an operation record,
  not consumption. The pair advisory lock serializes concurrent grants.
- `commit` prices actual usage, optionally inheriting model/request type from
  the reservation. It accounts a real call even past a commercial cap.
- `NOT_SENT` commits release the reservation without charging, regardless of
  the charge-on-error rule. Expired reservations stop counting immediately;
  the elected minute sweep marks them EXPIRED without moving money.
- A `NOT_SENT` commit for a `transactionId` that holds no operation answers 200
  `RELEASED` with zero credits and the `NO_RESERVATION` warning, and closes the
  id with a tombstone. An SDK releases on every failure path, including while
  its reserve is still in flight: with the id left free, that reserve could land
  after the release and hold credits nobody releases until its TTL. The
  tombstone is one RELEASED row carrying the `transactionId`, both hashes and
  the stored answer, the licence and `warnings = {NO_RESERVATION}`, with zero
  credits and no pricing, vendor cost, `report_seq` or counter snapshot. Model
  and request type are optional on that request and nothing is looked up: no
  model, no rule, no unauthorized-use lookup, no `MODEL_USAGE_UNAUTHORIZED`
  event, no usage event, no journal row. The columns the table forces hold
  `model_ref` as sent or empty, `request_type` as sent or `COMPLETION` (the
  column is NOT NULL and has no neutral value), and `authorized = true` with no
  denial reason, so the row never counts as an unauthorized use. Afterwards the
  id behaves like any closed operation: the same release replays, and a reserve,
  a commit with usage or another body answers 409 `TransactionIdReused`. An
  ungranted pair still answers 404 and leaves nothing.
- Every phase that plans persists the window rollover it resolved, as a numeric
  report does: a reserve, a refused reserve, a release and a commit that charges
  nothing emit `PERIOD_ROLLED_OVER` and reset the counter. A replay returns
  before planning and writes nothing.
- Matching retries replay immutable phase response snapshots, with
  `Idempotent-Replayed: true`, before any writes. Conflicting bodies and reserves
  on closed/expired operation IDs return TransactionIdReused.
- The existing report plan/apply path remains the sole counter writer. The AI
  operation stores charge/balance evidence in the same transaction as the
  counter and outbox. No prompt or provider response is stored.

## Refunding an inference

`POST /instances/{instanceSlug}/entitlements/{entitlementSlug}/usage/inferences/{transactionId}/refund`
(`refundAiInference`, `write:instances`, the report's scope) gives back credits
charged for one inference. Body: `{credits?, reason?}`; `credits` is a positive
decimal string and defaults to everything left; `reason` is at most 500
characters. `Idempotency-Key` is required.

A refund is evidence correction, not a new kind of counter movement. The use
case (`refundaiinference`) composes the report use case into its own
transaction, so the report path stays the sole counter writer:

1. It resolves the pair like the history reads do, takes the pair's advisory
   lock, and answers a replay of its key from `ai_inference_refund` before
   anything else.
2. Under the lock it reads the inference the `transactionId` names (the newest
   one, since an identifier older than the idempotency window can be used
   again), requires `COMMITTED`, and computes what is left: `credits_charged`
   minus the sum of the inference's refunds. Nothing left, or nothing ever
   charged (an unauthorized operation, a release, a tombstone), is refused.
3. It sends a negative `append` report for the amount under the same key, as
   the journal row's `transactionId`, with the metadata `{"refundOf":
   "<transactionId>"}`. The reason is not copied there: journal metadata must
   hold no personal data. That report is an ordinary one: it takes the lock
   again (re-entrant), dates itself, rolls the window over, writes the counter
   and the `usage_ledger` row and emits `ENTITLEMENT_USAGE_REPORT_ACCEPTED`. No
   event of its own is added.
4. It appends the link: one `ai_inference_refund` row with the inference, the
   amount, the reason, the key, the journal's `report_seq`, the report's instant
   and the caller. `ai_inference` is never updated.

What follows from the movement being a report:

- **Window.** The refund lands in the window open when it is made. Once the
  charge's window has closed, the closed window keeps what it counted (its
  `PERIOD_ROLLED_OVER` already said so, and billing may have read it) and the
  refund lowers the open window's counter.
- **Below zero.** A negative report on a credit pool is never refused by the
  limit and the counter is not floored: a refund larger than the open window's
  consumption leaves it negative, which is headroom for that window.
- **Grant.** A report needs the pool to be granted to the instance at its
  instant, so a refund on a pool the instance no longer holds answers 409
  `RefundAiInference.PoolNotGranted`. The record stays readable.
- **Gate.** AI usage off answers 403 `AIUsage.Disabled`, as every AI use case
  and every report on a credit pool does.
- **Precision.** The counter moves by the amount as a float64, like a commit's
  charge; the exact amount is the link's `credits` (`NUMERIC(38, 6)`).

Idempotency follows the numeric report's `Idempotency-Key` header, format
included, with two differences. The key is required, since a refund sent twice
without one would refund twice. And it is remembered for as long as the refund
is, not for `KAITEN_USAGE_IDEMPOTENCY_WINDOW`: the lookup is the unique key
`(instance, entitlement, refund_key)` of the link table. The same key with the
same inference, amount (compared as a number) and reason answers the original
refund with `Idempotent-Replayed: true`; with anything else, or when a plain
numeric report of the pool already took the key, 409
`RefundAiInference.IdempotencyKeyReused`.

| Status | Code | When |
| --- | --- | --- |
| 404 | `RefundAiInference.ContextNotFound` | no such instance or credit pool in the organization |
| 404 | `RefundAiInference.InferenceNotFound` | no inference under this `transactionId` on this pair |
| 409 | `RefundAiInference.NotCommitted` | the inference is RESERVED, RELEASED or EXPIRED |
| 409 | `RefundAiInference.NothingToRefund` | charged nothing, or already refunded in full |
| 409 | `RefundAiInference.ExceedsRefundable` | `credits` above what is left (`errors[0].value`) |
| 409 | `RefundAiInference.IdempotencyKeyReused` | the key holds another refund, another body, or a numeric report |
| 409 | `RefundAiInference.PoolNotGranted` | the instance no longer holds the pool |
| 422 | `RefundAiInference.IdempotencyKeyRequired`, `.InvalidIdempotencyKey` | no key, or not `[A-Za-z0-9._:-]{1,128}` |
| 422 | `RefundAiInference.InvalidAmount`, `.InvalidReason` | zero credits; a reason out of bounds (the schema refuses the other shapes) |

The history reads list each inference's refunds, oldest first, as `refunds:
[{id, credits, reason, reportSeq, createdAt, createdBy}]` (always an array) and
their sum as `credits.refunded` (absent when there is none). `credits.charged`
does not change: what the inference costs net is charged minus refunded.

## Configuration

The shared configuration loader accepts:

| Variable | Default |
| --- | --- |
| `KAITEN_USAGE_IDEMPOTENCY_WINDOW` | `840h` (minimum `24h`) |
| `KAITEN_USAGE_MAX_RESOURCES` | `10000`: resources one instance may count per [per-resource entitlement](#per-resource-entitlements) |
| `KAITEN_AI_RESERVATION_DEFAULT_TTL` | `10m` |
| `KAITEN_AI_RESERVATION_MAX_TTL` | `1h` |
| `KAITEN_AI_FLAG_CACHE_TTL` | `30s` |

The default TTL must be positive and no greater than the maximum. `ttlSeconds`
may override it per reserve. AI rollout authority is the **platform-owned Kaiten
`ai-credits` feature flag**, not a configuration boolean. Customer flags,
billing licences, SDK opt-in and localhost cannot enable the API. An absent,
disabled, unready, malformed or failed source denies AI. Omitted policies deny.
Operational refusals are 403 `AIUsage.Disabled`: reserve and its exact replay.
The flag admits new activity; it never refuses evidence. A commit (NOT_SENT
release and exact replay included) and a numeric adjustment of a persisted AI
pool are accepted and recorded the same way whether the flag is on, off or
unavailable, and deleting an instance, a customer or an organization is not
blocked by its AI rows. Ordinary numeric attempt accounting is retained, including missing,
unsupported and validation/load-failed targets: while off a query-only original
catalogue-type check runs before those failures, and the attempt is submitted
after this report's owned transaction unwinds (an ambient caller transaction may
still surround the call). While off a known-AI report counts nothing, accepted
or not; a failed type lookup
fails closed rather than guessing that the target is ordinary. GraphQL reports
the same code/status through its existing error presenter.

The operator selects one trusted source using the existing platform organization
and API URL/token-file wiring, independently of `metered.enabled`. A remote
source never falls back to customer/local flags when unavailable. Without a
remote source, the local reader evaluates flags only from the explicitly named
platform organization; no organization means no authority and therefore denial.
A platform organization is not automatically exempt from this rollout flag.
The existing Kaiten repository/evaluator and OFREP provider remain the evaluators;
no second flag engine is introduced. Each remote reporter has a private stable
OpenFeature domain, so a separate reporter or credential rotation cannot replace
its flag authority. Credential-source loss is denied once the existing one-second
watcher observes it; there is no instantaneous file-removal cutover guarantee.

Owning operations resolve the authenticated organization's live flag **once,
before their transaction, planning, replay or writes**. Helpers and GraphQL
loaders consume the private organization-bound decision, never call providers
under locks, and reject a snapshot for another organization. Composed checkouts
use explicit consume-only module ports. A new operation always re-evaluates,
even if its context contains an earlier positive snapshot. The trusted source's
OFREP evaluations use explicitly closed AI-facts readers, preventing a rollout
flag from recursively evaluating itself or targeting on gated AI facts.

GET `/ai/capabilities` requires an authenticated organization caller, no extra
product scope, returns the current same-organization platform decision and sets
`Cache-Control: no-store`. It remains available while off; availability is not
permission to consume a pool. Models, conversion rules, inference/reservation
reads, external classified catalogue/usage views and AI-target mutations use the
same policy. Internal billing/effective arithmetic, immutable journals/exports,
audit evidence and invoices remain readable under their existing scopes,
including deleted-resource financial evidence. Ordinary licence invoice previews
also stay independent of AI availability: they compute financial amounts without
admitting usage or charging anything. Scheduled plan changes check the new target
licence only, not the existing plan or held add-ons already in the billing basis.
New subscription activation still preflights its complete selected/held grants.
Trusted fulfilment of already-paid ACTIVATION checkouts remains financial
bookkeeping, not operational AI admission.

AI maintenance expires overdue reservations for every organization, flag on or
off, in bounded batches of one statement over the expiry index: expiry changes
a status, never a balance. The open-holds gauge resolves the
flag separately for each organization on each run; disabled/unavailable
organizations have no observed AI gauge. General retention and billing jobs are
unchanged. No data is deleted when the flag is disabled.

For prepared local development, configure the trusted local platform organization.
The **separately authorized `local-ai` profile** converges its `ai-credits` flag;
the ordinary demo profile only reads eligibility before synthetic AI data and
never enables the flag. The identity-only `dev` profile and startup do not seed
product flags. API examples/Helm contain durations, not a rollout switch. See [local development](../../../../DEVELOPMENT.md) for the
operator-owned source/credential setup; no localhost or credential-class bypass
can authorize AI. Do not run a seed or change hosted flags merely to enable a UI.

The server reads the flag through a per-replica cache (`aiusage.CachedFlags`):
one answer per organization, true or false, is reused for
`ai_usage.flag_cache_ttl` (30 s by default, at most 1 h; `0` evaluates on every operation), and
concurrent operations on a cold organization share one source call. Enabling
or revoking therefore takes up to one TTL per replica, with no restart. When the
source errors or times out, the last answer is served for up to ten TTLs, then
admission closes again; an organization never seen stays closed. A revocation
issued during a source outage is not seen until the source answers or that bound
passes. Already-admitted atomic operations can finish using their local
decision; this is not an instantaneous cluster kill switch. Quiesce and drain
provider calls before planned disable. Pending reservations can still be
settled or released while off, since commits are never refused; a refused reserve
is not a zero-price or unmetered success. New-version creation of an AI-bearing
licence family is refused while off because the request supplies no canonical
copy-source version; ordinary metadata edits preserve hidden relations.

## Reads and events

Both usage gauges include `reserved` on credit pools. Inference history uses
keyset pagination and open-reservation reads filter expiry at query time.
History reads emit no outbox events.

- `GET /instances/{instanceSlug}/entitlements/{entitlementSlug}/usage/inferences`
  and `.../usage/reservations` read one pool. They need no current grant: the
  record of a pool outlives its removal from the licence. They answer 404
  `ListAiInferences.ContextNotFound` only when the instance or the credit pool
  does not exist, and an empty page for a pool the instance never used.
- `GET /usage/inferences` (`listOrganizationAiInferences`, `read:instances`)
  lists the organization's operations across instances and pools, newest first
  by report time, with `instanceSlug` and `entitlementSlug` on each row (absent
  once deleted). A slug filter that names nothing in the organization returns
  an empty page.
- Both listings filter on `status`, `transactionId`, `authorized` (`true` or
  `false`; a RESERVED operation matches neither), `modelSlug` (the catalogue
  model the operation resolved to), `model` (the model as sent, matched exactly:
  the only handle on a model the catalogue does not know) and `requestType`; the
  organization listing adds `instanceSlug` and `entitlementSlug`. The range
  defaults to the last 30 days and ends at the usage clock, the database's, the
  current millisecond included; the limit defaults to 50 and stops at 500.
- Each row carries `pricing`, `licenseId`, `licenseSlug` (absent once the licence
  is deleted), `warnings` (always an array), `reportSeq` and `vendorCost
  {reported, computed, currency}`.
- Tombstones (RELEASED with `NO_RESERVATION`) are left out of both listings
  unless the caller filters `status=RELEASED` or a `transactionId`.
- A `pricing` document that cannot be decoded does not fail the page: the row is
  listed without `pricing`, with the read-side warning
  `PRICING_SNAPSHOT_UNREADABLE`, and the error is logged with the inference id.
- Like every AI use case, the reads pass `aiusage.Policy` first: 403
  `AIUsage.Disabled` while the organization's flag is off.

AI outcomes appear only on AI report
responses. Existing usage crossing webhooks do not carry the request-specific
AI outcome. New events identify soft-maximum crossings and unauthorized usage;
the latter is bounded to one per pair/model/request type/UTC day.

## Precision and operational limits

Rate-vector pricing uses exact decimal arithmetic and half-up rounding to six
places. Computed and charged evidence uses NUMERIC(38,6). The legacy authoritative
usage counter is still float64. At very large balances (about 1e10 credits in a
window), a small six-place charge may not be representable within half a
quantum. The commit is still applied: the inference happened and the provider
was paid. The exact charge is in `credits_charged`, the answer and the row carry
the warning `COUNTER_PRECISION_DEGRADED`, and
`ai_counter_precision_degraded_total` counts it. Only a counter that is no
longer a number (infinite or NaN) fails the commit. Applications needing that
range must not treat this implementation as an arbitrary-precision balance.
This limitation requires a future exact-counter migration, not a silent change
in how usage reports or billing journals interpret existing values.

The operation table is plain, not partitioned, and no inference
retention/purge policy is implemented in this slice. Billing's partition helper
(`usageledger/partitions.go`) is on main now and is what a later change would
reuse.
The dedup horizon controls recognition, not deletion of historical evidence.

## Billing integration seams

`state.go` loads the grant limit and database clock after the pair lock.
`usecase.go` dispatches the value kind before phase-specific dedup/planning.
`apply.go` is the single counter write; billing's journal INSERT and report
sequence belong immediately after the counter upsert. AI correlation is
`value.transactionId` / `ai.transactionId`, independent of billing's generic
Idempotency-Key request header. AI requests reject a supplied Idempotency-Key
with 422 `AiIdempotencyKeyUnsupported`: numeric header keys are never consumed
by AI debits. The outer `transactionId` is null for AI responses; `ai.transactionId`
is its phase key. AI phase replay preserves the original effective limit,
source and provenance; numeric journal replay keeps billing's null source/provenance.

Actual positive AI charges and numeric adjustments advance `report_seq` and
append one billing usage journal row in the same transaction as the counter,
operation and outbox; the AI operation keeps that `report_seq`. Reserve, release,
zero-charge commits and phase replay write no debit journal row. The gate uses the effective entitlement at the single
post-lock report instant, including add-ons, vouchers and instance exceptions.
The AI migration follows billing's latest migration; rolling back AI leaves
billing's effective entitlement view and shared foreign-key targets intact.

### Trusted paid activation fulfilment

The AI rollout switch does not roll back truthful payment booking. A trusted
internal **already-PAID ACTIVATION** may fulfil its existing pending selection
through `billing/incomplete.Settle`, including the licence move and
`AttachPaid`/`RedeemPaid`. This is a narrow financial fulfilment exception, not
new AI admission: new external AI mutations and every AI model/rule/catalogue,
usage/reserve/commit/release/replay operation remain gated while off. No deferred
activation status, retry lifecycle, repricing or alteration of the original
billing basis is introduced. Blocking this fulfilment instead requires a
separately designed durable deferred lifecycle; silently skipping it or rolling
back recorded payment is not safe.

### Unmerged prototype databases

This clean billing-based stack renumbers the AI migration to
`20261110000000_ai_credits.sql`, above every migration on `main`: the earlier
prototype's `20261022230000_ai_credits.sql` collides with billing's audit-actor
migration, and goose refuses a pending version below one already applied.
Do not apply this stack automatically to a database that already ran the earlier
unmerged AI prototype. Its migration history and existing AI tables need a
reviewed upgrade path first; preserve that database and do not reset, migrate or
reseed it as part of switching branches.

The same holds for a database that applied this branch's own earlier
`20261024173426_ai_credits.sql`: goose has that version recorded with no file
behind it, and reads `20261110000000` as pending over tables that already exist.
Such a database needs the same reviewed path, not an automatic migration.

## Per-resource entitlements

Everything above is about credit pools, which count per instance. A `NUMBER`
entitlement can instead count **per resource** (`limitScope: RESOURCE`, set at
creation and immutable): the instance holds one counter for each object its
customer creates in the vendor's product, every one measured against the one
limit the licence grants. "Four sources per competitor" is four for Stigg, four
for Paid, each apart.

| Method and path (under `/instances/{instanceSlug}/entitlements/{entitlementSlug}`) | Scope | What it does |
| --- | --- | --- |
| `POST /resources/{resourceKey}/usage` | `write:instances` | The entitlement's report, for one resource: same body, headers and answers |
| `GET /resources/{resourceKey}/usage` | `read:instances` | One resource's usage against the limit; a resource nothing was reported for reads 0 |
| `GET /resources` | `read:instances` | The resources that hold a counter, by cursor, in key order (bytewise) |
| `DELETE /resources/{resourceKey}` | `write:instances` | Forgets the counter, when the object is gone; 204 even if there was none |

A resource is a key the vendor chooses: 1 to 128 characters of `[A-Za-z0-9._:-]`,
matched exactly and case-sensitively, never `.` or `..` (HTTP clients and proxies
normalize dot segments away). It is not declared: its first accepted report
creates the counter, and a refused one creates nothing. Kaiten stores nothing
else about it, so it must carry no personal data. A path segment is read
percent-decoded once (`comp%3A123` is `comp:123`).

**What the report does** is what it does on any entitlement, per resource: the
entitlement's aggregation method folds the value into the resource's counter,
the gate compares it with the limit, each resource has its own window start,
and `Idempotency-Key` is scoped to the instance, the entitlement **and the
resource**. The limit is the effective one -- licence, add-ons, boosts and
exception -- and raising it raises it for every resource.

**Refusals** (all 422 unless said): `ReportEntitlementUsageMetric.ResourceKeyRequired`
(the entitlement's own report route on a `RESOURCE` entitlement),
`.ResourceKeyNotAllowed` (a resource route on an `INSTANCE` one),
`.InvalidResourceKey`, and `.ResourceLimitReached` when a report would open a
resource past `KAITEN_USAGE_MAX_RESOURCES` (the counters already there keep
counting; deleting one frees its place). The read, list and delete answer
`NotPerResource` on an `INSTANCE` entitlement. A combined entitlement
(`usageSource: COMBINED_USAGE`) is always `INSTANCE` and has no counter to report
on, so a report to it, on the entitlement's route or on a resource's, answers
`ReportEntitlementUsageMetric.EntitlementIsCombined` as soon as the pair is
resolved, before the route is checked: `.ResourceKeyNotAllowed` is for the other
`INSTANCE` entitlements. The read, list and delete answer it `NotPerResource`, as
they do any `INSTANCE` entitlement. A metered or overage price cannot
meter a `RESOURCE` entitlement (`CreateLicensePrice.UnsupportedLimitScope`,
`UpdateLicensePrice.UnsupportedLimitScope`, `CreateAddonPrice.UnsupportedLimitScope`):
an invoice has no line per resource. A seeder's `WriteSnapshot` refuses one too.

**Storage.** One counter per `(entitlement, instance, resource)` in
`entitlement_resource_usage`. The pair's `entitlement_usage` row stays the
entitlement's own row: the report path rewrites it, in the same transaction and
under the same pair lock, as the **highest counter among the resources in the
window the write landed in**, and it keeps the pair's one `report_seq`. So every
reader of that row -- the gauges, the dashboard, the targeting facts, the quota
check of a plan change, the customer portal -- reads the resource closest to its
limit, and the entitlement's usage carries a `resources` block (`count`, and
`atLimit` among the counters of the current window). `usage_ledger` gains a
nullable `resource_key`; a resource's reports keep the pair's `reportSeq`, so
the journal's key does not change, and the list and the exports take a
`resourceKey` filter and a `resource_key` column. Reports of two resources of one
instance and entitlement run one after the other, under the pair's lock, as two
reports on one entitlement do.

Each report of such an entitlement sorts the pair's resources, up to the
ceiling, under that lock, and a read counts them: `ponytail:` comments on the
queries name the upgrade path (a counter moved by the report) if an
entitlement ever gets hot.

**Events.** The usage events keep their names and gain `resourceKey`, absent for
an entitlement that counts per instance: report accepted and rejected, the cap,
the warning threshold, `USAGE_REACHED` (the resource's own usage) and the period
rollover, which closes each resource's window on that resource's next report.
`INSTANCE_ENTITLEMENT_RESOURCE_DELETED` announces a deletion that removed a
counter; it writes no journal row and does not move `report_seq`. A notification
of one of these events names the resource.
