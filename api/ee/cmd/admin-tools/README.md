# Cloud admin tools (local, unpublished)

This entrypoint extends the existing Core `kaiten-admin-tools` command tree.
Core operations and aliases still read `KAITEN_DATABASE_CONNECTION_STRING`.
The `migrate saas up`, `migrate saas status` and `migrate saas version`
commands use only `SAAS_API_DATABASE_CONNECTION_STRING`, the legacy migration
Job's environment variable. Supply the separate SaaS migration role and name
the database in the DSN itself; ambient `PGDATABASE` does not count. Do not use
a Core or serving credential. Use a direct PostgreSQL endpoint or a verified
session-mode proxy for `up`; transaction-pooling mode is unsupported because
the advisory lock must be held on the same backend throughout.

`status` and `version` are read-only, even on a fresh database. `version` exits
nonzero if behind. `up` supports a fresh dedicated store (no application tables,
with no ledger or the Goose zero baseline) and is a no-op on recognized v3.
If an existing v1 or v2 is found, including a partial earlier run, use a
separately reviewed upgrade: the unchanged v3 SQL drops the old demo ownership
columns. There is no Cloud down command in this slice.

The preflight rejects unrelated relations, unexpected ledger histories, and
inconsistent column shapes before Goose runs. This is misbinding defense, not
proof of a database's identity or complete schema/ownership/data validation.
An unrelated completely empty database is indistinguishable from a new SaaS
store; use database-specific grants and separately scoped Job Secret bindings.
Do not overlap other schema changes with this command.

The Cloud tool retains the legacy Jobs’ `wait-for-api` flags and base-path
join (SaaS blob `cd5abbf4bca5b835de64523091c3dd5a90490454`). It sends only
bounded, unauthenticated GET probes to the explicitly supplied HTTP(S) URL,
with no redirect or proxy environment. It defaults to `/healthz` appended
to the base URL and a five-minute timeout. The supported timeout range is
above zero through ten minutes; the interval is 100 ms through one minute.
Choose the route advertised by the approved deployment. Success proves only
that the route returned HTTP 2xx, not schema, worker, or provider readiness.
Registering the legacy commands below does not install or replay any Job.

`kaiten-admin-tools webhook-journal-status --store-id <uuid>` can inspect an
already prepared candidate using only `KAITEN_EE_JOURNAL_INSPECTION_DSN`. The
dedicated read-only login needs schema usage, SELECT on the pin/generation
and reservation columns in `control` (`singleton`, `store_id`,
`writer_generation`, `reserved_rows`, `max_rows`, `reserved_evidence_bytes`,
`max_evidence_bytes`), and on `state` and `claimed_at` in `attempt`. Do not
grant evidence, admission or DDL privileges. This is an operator-only
aggregate snapshot: it emits counts, configured capacity, the oldest
unresolved timestamp and whether a generation is set. It never prints
individual attempts or bodies. An unprepared/misbound store does not yield
a healthy empty result. One short read-only transaction is bounded to five
seconds and is not a continuous probe or evidence of compatibility, writer
drain, successful delivery, or readiness. There is no preparation/activation
command. Do not run against a live store without separate approval.

`kaiten-admin-tools webhook-journal-check --database <name> --store-id <uuid>`
is a separate schema/catalog check for an already prepared PostgreSQL 17
candidate. Take both pins from the approved installation record, not from
the target being inspected. Provide `KAITEN_EE_JOURNAL_INSPECTION_DSN`
explicitly with the same database name in the DSN. Use a dedicated check-scoped
read-only login, not the runtime, Core, or migration role. This check needs
schema usage in `public` and `kaiten_ee_delivery`, ordinary read access to the
PostgreSQL catalogs, and SELECT only on `public.goose_db_version` columns
`id`, `version_id` and `is_applied` and `kaiten_ee_delivery.control` columns
`singleton` and `store_id`. It does not need access to attempt, hold, admission
or evidence rows. This is a credential requirement, not a grant recipe.

It runs in one repeatable-read, read-only transaction with a five-second
deadline. Wrong or missing pins, catalog drift, or ledger histories other
than applied 0–3 fail without printing SQL, connection details, pin values,
or application data. Success reports only that the specified schema/catalog
checks passed in that snapshot. See [scope and residuals](../../internal/database/history/README.md#prepared-candidate-check).
Do not run against a live store without separate approval or overlap with DDL.

`kaiten-admin-tools webhook-journal-unresolved --database <name> --store-id <uuid>`
returns the oldest unresolved initial-send and resend attempts together from
the same pinned, checked snapshot. Its separate read-only
`KAITEN_EE_JOURNAL_RECONCILIATION_DSN` login needs the check’s access plus SELECT
on `attempt` (`attempt_id`, `state`, `claimed_at`) and `resend_attempt`
(`attempt_id`, `phase`, `outcome`, `claimed_at`). Do not extend either
credential to evidence or application writes. `--limit` defaults to 20 and
allows 1–100 records. Output contains only attempt IDs, kinds, phases and
UTC claim times. Treat that output as operator-only. It cannot resolve,
discard, refund or redrive anything. No rows does not mean every legacy
effect was captured. The deadline bounds the read, not the number of rows
the database has to examine.

`kaiten-admin-tools svix-plan-event-types --spec app/openapi.yaml`
reads a local OpenAPI 3.1 release contract and prints its SHA-256 and sorted
webhook event names. It does not resolve references, use provider credentials,
call Svix, or calculate removals against an installed environment. The scoped
`svix-import-event-types --apply --spec <file> --spec-sha256 <sha256>
--origin <regional-https-origin> --key-file <mount> --key-sha256 <sha256>`
upserts that release’s declared types without archiving unrelated event types.
Use the scoped environment key for the exact installation, not a Svix
management key. Both pins come from trusted release/installation records.
There is no automatic retry: verify the bound catalogue before rerunning an
ambiguous outcome. The command is not a Helm hook and must not run alongside
the legacy catalogue owner.

## Relocated split-SaaS operator commands

These Cloud-only commands preserve the split operator's inputs and behavior. They
are not called by API startup, `migrate`, or `wait-for-api`. Run only with the
approved installation's existing identity, endpoints and mounts; the Cloud tools
do not create a Job, service account or permissions for them.

| Command | Effect and prerequisites |
| --- | --- |
| `svix-import-event-types-legacy` | The split `svix-import-event-types`, renamed here to avoid replacing the scoped command above. Reads `SVIX_API_KEY` and `SVIX_OPENAPI_SPEC_URL`. Imports the fetched JSON spec into the key's environment with `replaceAll=true`: event types absent from that spec are archived. It refuses a spec with no webhooks. Use only as the sole approved catalogue owner, not alongside the scoped import, split Job, or the bootstrap import for that environment. |
| `kbk-bootstrap` (alias `svix-bootstrap`) | The full in-cluster vendor bootstrap. Ensures the Clerk and Core organization, applies the existing KbK configuration, ensures the same consumer credentials, provisions Svix, then publishes the platform identity ConfigMap. Retains the checked-in defaults and existing environment, mounted Platform and Clerk credential, Kubernetes, and AWS bindings. Svix catalogue reconciliation is part of this path when the spec URL is configured. |
| `kbk-bootstrap-local` | Explicit local stack/fixture command, not a cluster bootstrap. Retains file-backed reporting credentials and the mutually exclusive `--skip-tracked-instances` and `--only-tracked-instances` modes. Do not run it against hosted installations. |
| `register-fleet` | Creates or converges the KbK customer and instance rows for a manually installed fleet. Preserves the derived organization slug or explicit internal UUID exception, conflicts, and the existing fleet inventory, licence and lifecycle inputs. |
| `rotate-token` and `revoke-token` | Preserve the existing issued-token store and scope definitions. Rotation mints, probes, publishes and verifies the replacement before revoking the old token. For cross-cluster credentials, use the legacy two-step `--skip-revoke` flow and confirm consumer turnover before invoking `revoke-token` on the superseded slug. Observing a remote secret copy or elapsing the wait does not prove consumer turnover. |

Source: [split SaaS admin-tools at `4c3141d9fb43702b5a1afaaf91e0b640ec9305d5`](https://github.com/kaitencloud/saas-api/tree/4c3141d9fb43702b5a1afaaf91e0b640ec9305d5/cmd/admin-tools).
The [relocated package](../../internal/commands/legacyadmin) carries the command
files and provisioning helpers/tests from that tree; `bootstrap_svix.go` extracts
only Svix bootstrap and its environment parsing from upstream `main.go`. Cloud
migrations, the bounded readiness waiter, the scoped importer and journal
inspectors remain their existing implementations.
