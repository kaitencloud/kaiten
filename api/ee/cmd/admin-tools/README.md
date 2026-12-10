# Cloud admin tools (local, unpublished)

This entrypoint extends the existing Core `kaiten-admin-tools` command tree.
Core operations and aliases still read `KAITEN_DATABASE_CONNECTION_STRING`.
The `migrate saas up`, `migrate saas status` and `migrate saas version`
commands use only `SAAS_API_DATABASE_CONNECTION_STRING`, also used by the
standalone SaaS migration Job. Supply the separate SaaS migration role and name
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

The Cloud tool preserves the split SaaS hooks’ `wait-for-api` flags and base-path
join (SaaS blob `cd5abbf4bca5b835de64523091c3dd5a90490454`). It sends only
bounded, unauthenticated GET probes to the explicitly supplied HTTP(S) URL,
with no redirect or proxy environment. It defaults to `/healthz` appended
to the base URL and a five-minute timeout. The supported timeout range is
above zero through ten minutes; the interval is 100 ms through one minute.
Choose the route advertised by the approved deployment. Success proves only
that the route returned HTTP 2xx, not schema, worker, or provider readiness.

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
another catalogue writer for that environment.

## SaaS operator commands

These Cloud-only commands are not called by API startup. The managed vendor
hook uses the local issuer database through `kbk-bootstrap --ensure-local`.
Use the matched chart and admin-tools image for the split SaaS operator hooks;
keep hooks off during a serving handoff or rollback. For manual runs, use only
the approved installation's identity, endpoints and mounts. The commands are
not themselves Jobs.

| Command | Effect and prerequisites |
| --- | --- |
| `svix-reconcile-event-types` | Used by the split SaaS catalogue hook. Reads `SVIX_API_KEY` and `SVIX_OPENAPI_SPEC_URL`. Imports the fetched JSON spec into the key's environment with `replaceAll=true`: event types absent from that spec are archived. It refuses a spec with no webhooks. Use only as the sole catalogue writer for that environment. |
| `kbk-bootstrap` | The full in-cluster vendor bootstrap. Ensures the Clerk and Core organization, applies the existing KbK configuration, ensures the same consumer credentials, provisions Svix, then publishes the platform identity ConfigMap. Retains the checked-in defaults and existing environment, mounted Platform and Clerk credential, Kubernetes, and AWS bindings. Svix catalogue reconciliation is part of this path when the spec URL is configured. |
| `kbk-bootstrap-local` | Explicit local stack/fixture command, not a cluster bootstrap. Retains file-backed reporting credentials and the mutually exclusive `--skip-tracked-instances` and `--only-tracked-instances` modes. Do not run it against hosted installations. |
| `register-fleet` | Creates or converges the KbK customer and instance rows for a manually installed fleet. Preserves the derived organization slug or explicit internal UUID exception, conflicts, and the existing fleet inventory, licence and lifecycle inputs. |
| `rotate-token` and `revoke-token` | Preserve the existing issued-token store and scope definitions. Rotation mints, probes, publishes and verifies the replacement before revoking the old token. For cross-cluster credentials, use the two-step `--skip-revoke` flow and confirm consumer turnover before invoking `revoke-token` on the superseded slug. Observing a remote secret copy or elapsing the wait does not prove consumer turnover. The outcome, with the new and superseded slugs, is printed on stdout whatever `LOG_LEVEL` says. A predecessor with no recorded slug is found by its name. The store records each credential's slug under `<key>.slug`, and `kbk-bootstrap` looks the stored credential up by that slug before its name, so a rotated credential (`<key>-rotated-<time>`) is kept rather than re-minted. |

Source: [split SaaS admin-tools at `4c3141d9fb43702b5a1afaaf91e0b640ec9305d5`](https://github.com/kaitencloud/saas-api/tree/4c3141d9fb43702b5a1afaaf91e0b640ec9305d5/cmd/admin-tools).
The [SaaS admin package](../../internal/commands/saasadmin) carries the command
files and provisioning helpers/tests from that tree; `bootstrap_svix.go` extracts
only Svix bootstrap and its environment parsing from upstream `main.go`. Cloud
migrations, the bounded readiness waiter and the scoped importer keep their existing
implementations.
