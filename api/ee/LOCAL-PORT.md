# Cloud edition port

The nested Go module builds with `GOWORK=off` and resolves Core to `..`.
Core does not import this module. In unified Cloud mode, `kaiten-api` runs
Core and the [SaaS handlers](internal/saas/README.md) in one deployment with
one Dapr subscription. The SaaS database and credentials stay separate.
`--serve-retained-saas` is the split rollback entrypoint, not a second
workload in unified mode. `kaiten-admin-tools` is the separate operator
binary. Use only disposable credentials and fixtures for local tests.

## Local development preview

Follow [Run both editions locally](../../DEVELOPMENT.md#run-both-editions-locally)
for two isolated Compose projects and the two Console editions from one
checkout. The SaaS stack uses the ordinary v0–3 SaaS history on a separate
local database with a different migration role and read-only serving role.
It does not run the webhook journal or demo continuation candidate SQL and
has no external provider credentials. This preview is not a migration of a
retained deployment.

For a separate install of the shipped images with fresh test databases, see
the [isolated NPD runbook](rehearsal/npd/README.md). This provider-off smoke
is not an upgrade of the existing NPD release or a replacement for full
SaaS parity and rollback testing.

## Offline single-checkout check

From the Kaiten root, run `bash api/ee/test-single-repo.sh` with the Go
toolchain and modules already cached. It builds from a temporary API source
snapshot without the Git worktree, sibling SaaS checkout, local config,
or runtime credentials. It rejects other local module replacements and checks
the native role graphs and two static Linux/amd64 outputs. The SaaS serving
artifact is `kaiten-api`;
only operators need the separate one-shot `kaiten-admin-tools`. The check
retains no package and does not run schema or start either workload.

Route-table tests compare both listeners with Core. Only the selected demo
status read is added on the tenant listener; the optional Clerk gateway check
adds only the documented private paths, outside `/api`. These are backend
architecture checks, not provider/worker parity or an installed rehearsal.

## Implemented serving slices

In the unified vendor role, onboarding and checkout call the organization-
scoped Core facade with the existing KbK onboarding credential, read again
for each operation and each list page. The checkout sweep starts after Core
is bound. A valid Clerk signature permits the callback to reach the handler;
a separate Platform credential authorizes the deletion. The local operation
uses the former Platform SDK's 30-second deadline, or the caller's earlier one.
Neither port falls back to HTTP on refusal. Vendor flag evaluation and webhook
quota use the existing Dogfooding credential and Core scope checks. The keyed
usage debit commits separately from the CDC receipt. The vendor requires at
least two Core database connections and admits webhook receipts to at most half
the pool before opening their transactions, leaving capacity for the debit.
Standalone still calls KbK; the split entrypoint keeps its HTTP adapters.

`cmd/server` uses the shared Core process and adds legacy `GET /api/demo/status`
only when `KAITEN_EE_DEMO_STATUS_ENABLED=true`. The Core and Platform listeners
remain separate. Demo status uses resolved organization auth, the trusted Core
flag source without a cache fallback, and a bounded separate read-only query
against the retained demo-run data. Neither port receives the caller bearer
or Core transaction context; a late reply is not a successful status. It preserves `is_demo`, `seeded`, and
`seeding` without exporting the stored entities. No seed/reset writer is
registered by this slice. Missing SaaS storage or flag wiring makes only this
route unavailable. Production flag provider configuration and legacy gateway
route cutover are unverified and not included.

The runtime process names its SaaS credential with the existing
`SAAS_API_DATABASE_CONNECTION_STRING` variable. Supply a DML-capable or
read-only role as appropriate for the enabled capabilities; the demo status
query needs only read access. Both roles require an explicitly named SaaS
database; `PGDATABASE` does not count. No fallback to the Core DSN. If an admin Job uses
the same variable name it must resolve it from its own scoped Secret; never
mount an admin DSN in the API Pod. No migrations run at API startup.

### KbK Clerk gateway check

The Cloud binary can verify the signature-only request from Envoy on its
**private** listener. It is absent by default, and no chart or live values
select it. The opt-in is `KAITEN_EE_KBK_CLERK_GATEWAY_SIGNING_SECRET_FILE`,
pointing at one dedicated mounted Clerk key via an absolute path. It reloads
that key on each check, never tries a generic Svix or fleet key, and does not
need a Platform or tenant bearer.

The check accepts POST at `/internal/ext-authz/svix/clerk-webhooks` and the
same path with Envoy's `/webhooks/clerk/event` suffix. It verifies the original
bytes and rejects repeated signature headers. The 256 KiB limit matches the
unified receiver candidate, not the split Gateway's 4 MiB configuration;
validate limits and body forwarding on the actual gateway before any move.
A 200 only permits a forward. The business receiver and the generic Svix
check are not installed by this selection; no event is applied or accepted
durably. Standalone fleet must not receive the KbK key. Keep the split
route/policy and delete owner until the unified receiver and deployment
binding are proved together.

## Admin and image roles

The Cloud admin binary uses Core's command tree and adds `migrate saas
{up,status,version}`. The two targets accept different environment variables
and preserve independent ledgers and migration identities. The legacy three
SQL migrations are embedded byte-for-byte. The read-only schema inspection
and write preflight refuse ambiguous/drifted stores; an existing v1 or v2
needs separately reviewed ownership preservation before upgrading. See the
[command notes](cmd/admin-tools/README.md) and [SQL source map](internal/database/history/README.md).
The Cloud admin command `svix-plan-event-types` reads the local contract
offline. `svix-import-event-types` can upsert the pinned release’s types to an
explicitly bound Svix environment but does not archive unrelated types. No Job
or automatic hook selects it. Sources at `4c3141d`: `cmd/admin-tools/sviximport.go` (blob
`66e4a0b72d5c138cb35a5aca06c515688479a72e`) and `svixprovisioning/svix.go`
(blob `d28224bb958c0ed9b0e04927fe890b47df87a8b8`). No provider SDK was pulled.

The shared Containerfiles opt in to the nested module with
`KAITEN_BUILD_EDITION=cloud` for both roles, including the API debug target.
Default Community release builds still require the clean CE export; do not use
a mixed worktree as a Community release builder input.

The same local Task/Compose stack selects the Cloud API/admin image pair
when `KAITEN_BUILD_EDITION=cloud`. The required SaaS migration one-shot waits
for Core migration, then uses only `KAITEN_LOCAL_SAAS_MIGRATION_DSN`; the API
gets only `KAITEN_LOCAL_SAAS_RUNTIME_DSN` for SaaS. Use two scoped test logins
to the same dedicated **local** SaaS database, distinct from Core. Prepare
that database and grants separately; this work does not create it or grant
roles. The dev defaults do not configure a flag source or enable demo status.
In Community, the SaaS one-shot exits without invoking the CLI. See
[local startup](../../DEVELOPMENT.md#cloud-local-preview) for mode selection.
The Compose render and shell exit tests are engine-free; startup and restart
behavior with a real DB and engine is not certified.

## Managed delivery control flow (not wired)

`internal/outboundwebhooks/delivery` models the new initial-send path. Commit
an exclusive claim and write intent before an external effect; read a fresh,
installation-bound commercial assignment and grant immediately before each
of the debit and send. Initial delivery, manual resend and endpoint writes
now share the bounded-start check, with an independent fresh read per effect.
An expired dispatch window, revocation or an unavailable read after a known
debit holds the work and remembers the charge. Unknown or lost replies hold rather
than repeat or refund; if the store cannot commit a disposition, the worker
returns retry. No Dapr handler or real provider is registered by this code.
A [dedicated PostgreSQL journal](internal/outboundwebhooks/delivery/README.md)
implements initial-send claims, exact transitions, protected evidence and the
legacy inbox boundary. It and the candidate schema remain unregistered. The
production graph does not link the worker. The fence owner, typed KbK/Svix
adapters, resend/reconciliation, vendor-path handling and installed transport
proofs remain outstanding. Transaction doubles and static SQL compilation are
not PostgreSQL integration evidence. A [fixture-only Dapr adapter](internal/outboundwebhooks/callback/README.md)
models separate publisher/sidecar verification, legacy inbox identity and
retry on refusal. It is not linked or advertised, and its HTTP tests prove
neither installed publisher trust nor broker retention. Cloud admin has a separate read-only
[aggregate status command](cmd/admin-tools/README.md) for an already prepared
candidate. It cannot create it, inspect evidence, or certify readiness.

The control flow is a new implementation from the approved plan, informed by
`internal/modules/outboundwebhooks/delivery/{handler,quota}.go` at the pinned
SaaS revision. It preserves the original inbox source name, not the legacy
retry/refund algorithm. The
[KbK/fleet authority adapters](internal/outboundwebhooks/delivery/kbk-authority.md)
have fixture-tested local and purpose-bound fleet reads; neither a live
authority publisher nor an enabled subscriber is included.

## Plan & usage read (not wired)

The [account candidate](internal/cloudops/account/README.md) combines a fresh
current human-admin read with a strictly bounded billing projection and an
edition-local Console transport. It is not served or selected, does not mint
customer sessions, and leaves the existing Plan, SDK, and payment-return paths
unchanged. It needs a concrete narrowly scoped binding read and coexistence
proofs before selection.

## Beta preference route adapter (not wired)

The Cloud route adapter preserves the legacy desired-state request and wire
shape and uses the authenticated organization from Core's post-resolution
context. It rejects organization machine credentials and requires the current
built-in organization administrator rather than accepting a generic scoped
machine or user role. The typed writer gets only the organization, flag and
desired state. It must resolve the bound KbK instance and validate flag stage
inside the same mutation as it updates this flag's preference. No broad
instance PATCH, client-selected target, or stage read followed by a separate
write is used. The route is not registered in the serving binary until the
narrow KbK writer and credential binding exist. Tests use a synthetic writer.

Source contract: pinned `internal/modules/betafeatures/handler.go` (blob
`cc418d7caff0e6c87e85130826e3cc8177342fac`) and `betafeatures_module.go` (blob
`7a46c7d803a714fbf73c3c2a21f3022b910b8101`). The old dogfooding client and
list-replacement mutation were not ported.

## Clerk callback adapter (not wired)

The candidate retains `POST /webhooks/clerk/event` and checks raw body and
single Svix headers before decoding. It accepts the three deletion shapes,
uses Core's stable provider ID derivation, and takes the trusted Clerk issuer
from configuration, not from the signed payload. A mismatched presented
issuer is refused. A replay-safe deletion port must check the issuer and the
current mapped resource before it mutates anything. In particular a
membership event must name the immutable Clerk membership ID; the old
organization/user pair alone cannot distinguish a removed membership from a
subsequent rejoin. Capture representative old deliveries before enabling the
stricter wire contract. Signed creates/updates remain no-ops for JIT.

The unmounted adapter also has a concrete Svix v1 raw-body verifier using
Go’s standard HMAC-SHA256, a bounded timestamp window and a fresh issuer-
bound key reader. Known-answer and rotation fixtures use synthetic keys
only. The configured key loader, gateway forwarding policy, SDK/wire
compatibility captures, and the transaction that proves/records the exact
mapped deletion or replay are still missing. These tests do not certify
upstream retry or actual vendor replay behavior.

Source contract: `internal/modules/incomingwebhooks/clerk/receiveevent/endpoint.go`
(blob `c69c0f2e3c7ed8c3ee1df795f6838f48de6262da`) and its `schema/event.go`
(blob `507b3d8b64fb22eb4c8aafca19899d6acd3b37ff`) and the per-request signing-key
behavior in `internal/platform/svixauth/verifier.go` (blob
`2627fe9f92cddc78a8202ef0ca2c6587eefeedde`) at `4c3141d`. Typed local
operations replace the legacy loopback Platform SDK protocol; no old token,
verifier source, or SDK was copied.

## Webhook subscription metadata (not wired)

`GET /api/webhooks` and `GET /api/webhooks/:webhookId` retain the tenant scope,
known denial vs unavailable checks, and webhook metadata shape. The trusted
binding resolver must select the retained provider app UID from the Core
organization. `ScopedMetadata` rechecks the app generation through the
inventory and separate canonical signing-key reads. It refuses incomplete
inventory and results from changed or canceled scopes. The list never asks
for keys; the detail returns a verified key with `Cache-Control: no-store`.
The [typed Svix source](internal/outboundwebhooks/subscriptions/svix_metadata.md)
was verified with offline fixtures only. The inventory caps and provider
error/key behavior still need acceptance in an authorized test environment.
The existing Console treats a successful list as the whole management
surface, so do not enable these in isolation.

Source contract at `4c3141d`: under `internal/modules/outboundwebhooks/subscriptions/`,
`getwebhooks/handler.go` (blob `d2b99eb61ec836251b10864e74c22dbe5d3fb8ca`), `getwebhook/handler.go`
(blob `2554d16bacb29b68f597a2c9dda408540dc61142`), and the common `entitlement.go` middleware
(blob `8d711006b54b155fdcb125105ea4108e95af8028`). No Svix SDK or credentials are included by this adapter.

## Webhook delivery list, detail and organization history (not wired)

The scoped message-detail adapter preserves the single endpoint’s attempts,
UTC wire timestamps, and `200` with `payload: null` for a proved delivery
whose payload expired. It keeps the existing non-metering discovery gate,
`read:webhooks`, and `no-store`. It rejects a detail or any attempt from a
different endpoint, message, or tenant and passes no bearer to its reader.
The 50-attempt limit is inherited; candidate body/text caps need checked
compatibility before serving. The endpoint’s message list preserves the
legacy page defaults, delivery-level counts and `hasMore`. It never requests
event payload or response text, and distinguishes a complete empty attempt
window (count zero) from an unproved one (count omitted). No provider reader
or management surface is selected. Organization history keeps the legacy
`{history:[...]}` attempt shape, including bounded response text. It rejects
an unowned endpoint, an unknown event-type read, or an incomplete endpoint
inventory instead of returning a misleading partial success. An event type
may be empty only on authoritative absence. The candidate caps history at
32 endpoints, 50 attempts per endpoint, and 256 KiB total response text;
assess these limits before exposing the contract. Subscription writes remain
separate.

Source at `4c3141d`, under `internal/modules/outboundwebhooks/subscriptions/`:
`getwebhookmessage/endpoint.go` (`a9fe42974d5bcb34365d9619d423a461ed7bcbcc`),
`getwebhookmessage/handler.go` (`90cb6a1122e6b35adace9d1029171eb9eaa90e0a`),
`messagelookup/lookup.go` (`bada024eb4bf164df0e72971d27c48724a933348`), and
`getwebhookmessages/{endpoint,handler,join}.go` (`11614d969dc64e24b20450d8cd5f429d5b1f17e9`,
`e4babee19b6ec84ea4c5f85d7eb81dbb664a8f05`, `b37d6895522904855e3bf86cb6bf25f9055f9990`),
and `gethistory/{endpoint,handler}.go` (`22b5f4b263cdf430c14a58a1ad80b44167acb80c`,
`d2a22ee28f1242648b52b4f77996895056c20702`).

## Webhook subscription mutations (not wired)

The [one-effect candidate](internal/outboundwebhooks/subscriptions/mutations.md)
ports non-chat create/edit and tenant endpoint delete. It rechecks stored
actor grants and the exact provider target after the intent and requires a
new, bounded KbK decision immediately before each write. It never infers
retry or cleanup authority. Acceptance requires exact provider evidence and
committed completion. Non-chat PATCH must verify the endpoint is enabled;
unconfirmed work is not retried. Chat transformations, vendor offboarding,
provider exclusion/preconditions, and a durable mutation journal are separate
boundaries. A lost client response after committed create is not deduplicated.

## Manual resend orchestration (not wired)

The manual resend state machine uses a separate request ID, not the original
event ID. It resolves the current human actor and immutable provider target
before inspecting a matching disposition, then validates exact endpoint
delivery history and retained payload before a new effect. It commits the
intent, rechecks actor/target and requests a fresh manual-resend KbK permit. It never debits quota. Known acceptance (queued) or
refusal must commit before being reported; ambiguity holds the same delivery.
The journal port must exclude a new key for a canonical delivery with an
active or unresolved attempt, across aliases and writer generations.

Sources at `4c3141d`, under
`internal/modules/outboundwebhooks/subscriptions/resendwebhookmessage/`:
`endpoint.go` (blob `c834b428a8d976c27a07b10fddd94edd69075c2d`) and
`handler.go` (blob `1fdf7b714c61fae770ed4e0fbffec2701e4772c0`). Adapted
delivery/payload checks and confirmed rate-limit semantics. The cutover HTTP
adapter preserves the legacy 202 body and definitive errors, requires one
canonical UUID `Idempotency-Key` (`409 ResendWebhookMessage.UpdateRequired`
when absent), and reports unresolved work as `409` with no new-key retry.
The unselected Cloud Console transport sends one request per attempt, keeps
the key stable, and aborts or drops the result on actor/org change. Neither
the adapter nor the Console transport is selected. Never enable the client
against a server that ignores the key, including the old split writer. Tests
use typed doubles. The candidate [PostgreSQL adapter](internal/outboundwebhooks/delivery/README.md)
provides exact replay and exclusions, separate bounded reservations and
no timeout takeover; it is not wired. The resolver refreshes Core human
grants after intent and passes only the scoped target identifiers to a
future owned-target driver. Installed header forwarding, keyless overlap,
real target/provider/KbK binding and PostgreSQL behavior remain unproven.

## Demo seed start (not wired)

The candidate accepts only the verified human tenant with current Core
`write:tokens` and fresh sandbox eligibility. It passes stable actor/tenant
references and a bounded lifetime (candidate cap: 30 minutes), not a bearer,
to the future seed starter. `202 {"status":"seeding"}` requires an exact
committed claim. A running or already-owned state remains a conflict. A lost
commit, failed flag read, or mismatched claim is not success or permission to
reclaim. The store must compare prior ownership and its fence atomically;
actual Ops Team delegation, seed recipe persistence and reset execution are
not implemented by this HTTP adapter. Confirm the credential/error contract
with old clients before enabling this stricter ingress.

Source at `4c3141d`: `internal/modules/demo/seeddemo/endpoint.go`
(`354944c3228f34aafa53c726f5f46443509a8fd0`) and `handler.go`
(`fcfb0214944b80a39051a74854f7ff9292a85258`). No old bearer handoff or
timeout-to-claim mechanism was copied.

The [continuation candidate](internal/cloudops/demo/continuation.md) adds a
private first-claim transaction for explicitly prepared, proven virgin
organizations, and a one-shot dispatch fence on the exact receipt. It never
updates existing v3 ownership or treats an uncertain claim/dispatch as
permission to run. Its guarded steps recheck the current human, sandbox,
and scoped Ops delegation; the raw store cannot be wired as a seed starter.
The candidate SQL is a disabled fixture, not a migration. No worker, route,
Core effect adapter, finalization or reset claim is enabled.

## Demo reset recipe (not wired)

The local recipe processes only a claimed ownership snapshot in the order
used by the pinned reset: instances, vouchers/add-ons and family links,
grants and reversed license versions, remaining catalogue and release
resources, metadata archival, customers and flags. It declines expired,
unbound, over-limit, missing or repeated ownership before starting any
mutation, and stops on the first unknown or denied outcome. Explicit known
absence is not replay authority. The intentionally retained voucher history,
flags, entitlements and service account are reported to the future caller,
not treated as deleted.

There is no reset endpoint, production driver, new lease schema or automatic
reclaim. The future store has to take the ownership snapshot atomically with
the claim; the typed Core driver has to prove current actor/sandbox authority,
the run generation and ownership for every separately started operation. A
slug alone does not prove that a replacement resource is owned. Compound
voucher, add-on and price operations need those same checks for each effect.

Source: `internal/modules/demo/seed/seed.go` (blob
`c04d0950e90b607f28b6d73a19c1d00d6a438023` at `4c3141d`). Offline fixtures
verify ordering, bounded claims, retained results and stop-on-error; they do
not exercise a DB lease or a Core deletion.

## Vendor onboarding ingress (not wired)

The onboarding candidate preserves the `POST /onboarding` path and its three
owned event types: instance deployed, instance deleted, and checkout session
completed. Its Svix v1 verifier shares only the wire check with Clerk and
requires its own deployment-bound key reader. After verifying the raw body,
the handler discards unrelated fields and submits only the instance/checkout ID,
installation pin, optional zone assertion, delivery ID and exact body digest.
It never chooses a provider destination from the payload. Only an exact
committed or replayed ownership receipt is acknowledged. The unmounted
[lifecycle candidate](internal/cloudops/onboarding/README.md) covers
invite-only checkout assignment and tombstone-bound instance deletion, with
Svix removal before Clerk and exact intent/reply records. It deliberately
does not provision instances or send invitations. No actual signing-key
source, lifecycle persistence or provider driver is selected. Unexpected
events are refused, not silently acknowledged; reconcile the subscription
filter and capture compatible responses before mounting.

Source at `4c3141d`: `internal/modules/onboarding/{handler,models,svix_verifier}.go`
(blobs `ceea03f134843c98f98d09a6cfe7891ccb8bd4fc`,
`39c245a8cd6dc64d41167639908473b07fe13bb6`, and
`2158908d8c4916fc65f70a0aba8cb519143b7efa`). Offline known-answer signatures
refuse another endpoint’s key and altered body bytes. Acceptance is faked;
the tests do not prove installed provider compatibility, retries or effects.

## Checkout reconciliation lifecycle (not wired)

The local sweeper runs immediately and periodically, with one synchronous
pass at a time. Start refuses to replace an unjoined run; Stop returning a
timeout is not a drain proof. The caller must use a single separately
authorized designated worker across split and unified deployments, and the
driver must check the current generation and mapped checkout before each
provider effect. No in-process lock proves external ownership or permits
blind retries. Fake-clock race tests cover start cadence and blocked drain.

Source: `internal/modules/onboarding/checkout.go` (blob
`0c53377f3cbae8f93ec4981f9a22be55399247d4` at `4c3141d`). The SaaS checkout
query, callback and provider mutation adapters are not active in this slice.

## Source map for the demo-status slice

From `saas-api` commit `4c3141d9fb43702b5a1afaaf91e0b640ec9305d5`.
This map documents the optional Core-listener demo reader. The retained
SaaS role uses the original handlers and is separate from this slice.

| Source at pinned revision | Git blob | Local adaptation |
| --- | --- | --- |
| `internal/modules/demo/getdemostatus/handler.go` | `b47c3b2f43bcdf312c78f38ff392774ea84cd15a` | `internal/cloudops/demo/status.go`: same status shape and bound-organization read, Core authorizer and rollout source. |
| `internal/modules/demo/getdemostatus/endpoint.go` | `1f6d49da40c76a7ec638a4cd0d0de9754748d4ba` | Same route on the authenticated tenant group, not Platform or Dapr. |
| `internal/infrastructure/database/queries/demo_seed_run.sql` | `a95cca89394eb57c5e0b0631774bfdaf0db509cd` | `internal/cloudops/demo/store.go`: SELECT projection only, no reuse of mutation SQL. |
| `internal/infrastructure/rundb/rundb.go` | `46195122c8fb6e0a61095e9763ec8d2db6cf809d` | Legacy decode/read semantics only, no lease or write behavior. |

This slice uses dependencies already pinned in the parent graph (Fiber, pgx, UUID,
and the existing test library). No third-party source was vendored or added by
this port. Preserve all source rights and review final notices separately before
any proposed publication.
