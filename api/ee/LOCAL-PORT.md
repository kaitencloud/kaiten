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
It has no external provider credentials. This preview is not a migration of a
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
or Core transaction context; a late reply is not a successful status. It answers what the SaaS role's own
route does (`is_demo`, `seeded`, `seeding`, `operation`, `resettable` and
`failure`) without exporting the stored entities. No seed/reset writer is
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
bytes and rejects repeated signature headers. This check has a 256 KiB limit,
independent of the split gateway’s 4 MiB configuration. Verify body forwarding
and the applicable limit before switching the gateway policy.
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

## Source map for the demo-status slice

From `saas-api` commit `4c3141d9fb43702b5a1afaaf91e0b640ec9305d5`.
This map documents the optional Core-listener demo reader. The retained
SaaS role uses the original handlers and is separate from this slice.

| Source at pinned revision | Git blob | Local adaptation |
| --- | --- | --- |
| `internal/modules/demo/getdemostatus/handler.go` | `b47c3b2f43bcdf312c78f38ff392774ea84cd15a` | `internal/cloudops/demo/status.go`: the SaaS module's own status type and bound-organization read, Core authorizer and rollout source. |
| `internal/modules/demo/getdemostatus/endpoint.go` | `1f6d49da40c76a7ec638a4cd0d0de9754748d4ba` | Same route on the authenticated tenant group, not Platform or Dapr. |
| `internal/infrastructure/database/queries/demo_seed_run.sql` | `a95cca89394eb57c5e0b0631774bfdaf0db509cd` | `rundb.Store.Latest` over a pool that is read-only by default: this slice calls no mutation. |
| `internal/infrastructure/rundb/rundb.go` | `46195122c8fb6e0a61095e9763ec8d2db6cf809d` | The same store as the SaaS role, so an expired lease and a failed run read the same on both listeners. |

This slice uses dependencies already pinned in the parent graph (Fiber, pgx, UUID,
and the existing test library). No third-party source was vendored or added by
this port. Preserve all source rights and review final notices separately before
any proposed publication.
