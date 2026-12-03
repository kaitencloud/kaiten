# Legacy SaaS Goose history

Local, unpublished import. Only the following three SQL blobs were imported;
no legacy Go sources, configuration, secrets, notices or license files were
copied. This record does not confer publication or distribution rights.

Source: the SaaS API Git object `4c3141d9fb43702b5a1afaaf91e0b640ec9305d5`,
paths under `internal/infrastructure/database/migrations/`. The dirty source
checkout was not used.

| File | Git blob | SHA-256 |
| --- | --- | --- |
| `00001_create_demo_seed_run.sql` | `80db8318cef9f8ecc441d3f064163ee763d0dbcb` | `78b8b37bb9a1ca9b88bd693af9c66eb18f71204a4e5183eefc1e25e526c677b5` |
| `00002_create_inbox_events.sql` | `4a9b76ee1f34f0b5c42b20e9e4c649e7b939f64a` | `e197677bce6c7f9e640e484af569a594c454ff9b71be56654510e23ff2a592c8` |
| `00003_widen_demo_seed_run_entities.sql` | `565e032ab08ac6bc59512e39b07cfcfcfefd9603` | `9e2221470a771511047c044585be289796a2fbd826cb563ca867a61b08d27d09` |

Do not rewrite the embedded SQL (including Down blocks) or move/rename the
legacy `goose_db_version` table. The SaaS database and its history must remain
independent of Core's even though each uses Goose's default table name.

## Delivery and resend journal preparation (disabled)

[`00004_create_webhook_delivery_journal.sql`](preparation/00004_create_webhook_delivery_journal.sql)
and [`00005_create_webhook_resend_journal.sql`](preparation/00005_create_webhook_resend_journal.sql)
are ordered additive candidates for plan §8. Neither is embedded or
registered. There is no command to prepare, enable, or roll them back in
this build. Do not execute them or add them to the legacy migrations
directory. The legacy migration commands still target versions 0–3 only:

| Command (Cloud admin binary) | Behavior |
| --- | --- |
| `kaiten-admin-tools migrate saas up` | Legacy history only; does not prepare the journal. |
| `kaiten-admin-tools migrate saas status` | Read-only legacy status; lists versions 1–3. |
| `kaiten-admin-tools migrate saas version` | Read-only legacy check; expected version remains 3. |
| `kaiten-admin-tools webhook-journal-status` | Separate read-only initial-send summary, not a migration or a resend/readiness probe. |
| `kaiten-admin-tools webhook-journal-check` | Separate read-only legacy-v3 and prepared-candidate catalog check. |
| Journal preparation | No command; disabled pending review. |

A store containing the candidate relations or any ledger version above 3
will be rejected by legacy preflight, even by read-only
`migrate saas status`/`version`. Do not use the legacy migration commands on a
store prepared out of band. Any future preparation target would require
separate owner and liability review and a tested split compatibility/rollback
baseline. It must not be a side effect of legacy `up`, replica startup, or
worker enablement. Installing schema would not open the writer fence.
See the [journal contract](../../outboundwebhooks/delivery/README.md).

## Prepared candidate check

The separate [Cloud operator check](../../../cmd/admin-tools/README.md) verifies
these properties in one read-only PostgreSQL 17 snapshot:

- The database name matches the explicit pin, and the single owner-provisioned
  control row matches the nonzero store UUID. An empty control table fails.
- Exact applied Goose entries 0 through 3 (in ledger ID order; no extra,
  duplicate or unapplied entries). Versions 4/5 must not appear in the legacy
  ledger. The exact public ledger, demo v3 ownership JSON column shape, and
  inbox (including its dedup key) must be present.
- All seven exact journal tables under `kaiten_ee_delivery`, including initial
  `new_work`, keyed `resend_admission` and canonical `resend_legacy_hold`.
  No unrelated application tables/views, triggers, rules, partitioning,
  inheritance or enabled row security; no candidate schema, table or column
  grants to PUBLIC.
- Column names, types, nullability, collation and defaults; validated CHECKs
  (including bounds, allowed membership bases and journal state/intent
  invariants); and expected immediate primary/unique keys and live btree
  indexes. Both resend pending guards must have their exact key and include
  unfinished and held outcomes. Catalog expression comparisons use PostgreSQL
  17's deparsed forms: equivalent but differently expressed DDL may be refused.

**Not checked:** physical/database-cluster identity beyond the two pins (a
clone retaining both would match); migration authorship or checksums in the
installed store; owners, non-PUBLIC ACLs, inherited privileges, or runtime
role behavior; other database objects/settings (e.g. functions, extensions,
publications, extra empty schemas, and sequences outside the candidate
schema); storage/column order, non-key constraint names, or concurrent DDL.
It does not read legacy demo/inbox contents or verify either reader's JSON
behavior. It does not read attempt, admission or hold records, validate the
writer fence/generation, key material, capacity or accounting, or prove
reconciliation, binding/queue retention, provider outcomes, or split/unified
compatibility. An exact catalog or empty journal is not permission to use
it, cut over, or skip any first-activation gate.
