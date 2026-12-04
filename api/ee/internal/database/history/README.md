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

Legacy `migrate saas up`, `status` and `version` recognize only the v0–3
history. Preflight rejects unknown relations and ledgers outside that history,
including stores with out-of-band webhook journal tables. Do not run these
commands on a different or extended store.
