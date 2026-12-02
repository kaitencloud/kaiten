# Kaiten platform chart

The default application chart does not install a database, operators, Dapr,
RabbitMQ, Debezium, a gateway, or secret-management infrastructure.

## Portable Community Edition

Prepare a compatible PostgreSQL database and schema before starting the API.
The only required infrastructure setting for a basic, internal CE install is
its runtime connection string (`api.secret.databaseConnectionString`) or a
reference to an ordinary Kubernetes Secret. See
[`examples/portable-values.yaml`](examples/portable-values.yaml) for a single
runtime DSN key, which does not mount other entries in that Secret. For a
DML-only serving role, keep `api.env.KAITEN_USAGE_LEDGER_EXTERNAL_PARTITIONS=true`
as in that example. Prepare the schema and run the usage-ledger partition task
with the owner credential before serving. Do not grant the API role schema DDL.

This profile does not run the CDC pipeline; asynchronous audit consumption and
CDC-dependent integrations are not available. Public ingress and browser/JWT
authentication are separate site configuration, not defaults or a bypass of
normal authorization.

## Cloud preview with two database histories

Cloud is opt-in and requires a matched, digest-pinned API, Console and
admin-tools in `cloud.images.{api,console,adminTools}`. Core and SaaS admin
commands use the same pinned Cloud admin-tools image. The chart checks
references, not whether the images represent the edition or can safely be
published. The application chart still creates no database or credentials.

After prerequisites and Core preparation, either verify the existing SaaS
schema with the dedicated admin CLI, or explicitly select the SaaS migration
stage: `cloud.enabled=true`, `cloud.migrate.enabled=true`, `api.enabled=false`,
and `app.enabled=false`. Name the separate existing Job ServiceAccount and
migration Secret/key in `cloud.migrate`. The ordinary Job runs only
`migrate saas up`. Wait for it to complete before opening either workload;
it has no automatic upgrade hook and does not convert legacy v1/v2 data.
Use the pre-existing owner workflow instead if another release owns schema
preparation. Do not run the legacy and new Jobs concurrently on the same store.

For serving, disable the preparation Job and set the scoped
`cloud.runtimeDatabase.existingSecret` and `existingSecretKey`, separate
from both schema-owner credentials and the Core runtime. Mount no operator
Secret in the API. `cloud.demoStatusEnabled` opts into the read-only route;
it also needs the trusted flag source. These settings do not activate EE
delivery or establish installed PostgreSQL permissions, CDC, queue retention,
or cutover and rollback compatibility.

## Operator-owned Svix catalogue

`cloud.svixCatalogue.enabled` renders one explicit Job using the matched Cloud
admin-tools image. Use a separate operator release with API, Console, ingress,
Dapr and all database Jobs disabled. Provide the existing ConfigMap’s binary
`openapi.yaml.gz` key, SHA-256 of the **uncompressed** OpenAPI contract,
approved regional Svix origin, and dedicated owner ServiceAccount and Secret
(`key` entry plus fingerprint of its trimmed content). The Job has no API
token, database credential, hook or retry and does not archive unrelated
types. Run only after the old catalogue owner is stopped; on an unknown
outcome inspect Svix before any rerun. This phase is off in both smoke profiles.

## Usage-ledger partitions with a DML-only API role

After applying the schema, run `kaiten-admin-tools usage-ledger ensure-partitions`
using the matched release and its schema-owner DSN in
`KAITEN_DATABASE_CONNECTION_STRING`. Schedule it daily under that credential,
monitor failures and the API's partition-runway metric, and run it explicitly
after a restore with missing months. The command creates the missing runway;
it does not migrate the schema or remove old partitions. With external
partitions enabled, each API readiness probe checks the current month and,
in the last 24 hours of the month, the next one. Row-level pruning still
protects unknown retention, uninvoiced usage, and the idempotency window. The
API does not create or drop partitions. Review empty partitions under your
database maintenance policy instead of dropping them by default.

A portable install needs only the runtime DSN in Helm values when the database
owner schedules the task externally. To run it in Kubernetes instead, opt into
`usageLedgerPartitions.enabled` and supply its separate owner Secret; the
reference serving example uses the migration Secret for this Job, never for
the API Pod. Use the same admin image version as Core.

## Application migrations and a CDC setup

For operators supplying compatible infrastructure, stage in this order:

1. Bring up the infrastructure first. For a new internal CE installation, use
   the assembled [reference prerequisites chart](../kaiten-infra/README.md).
   If you supply compatible infrastructure instead, verify the database and
   credential Secrets, event broker and bindings, and the controllers. The
   earlier `foundation-values.yaml` example remains a legacy workload-only
   render that expects controllers to exist already.
2. For a fresh schema, choose a single migration owner. With the platform Job,
   use [`examples/prepare-core-values.yaml`](examples/prepare-core-values.yaml)
   and a pre-existing Secret for the migration role. It runs the matched
   `kaiten-admin-tools` image before install/upgrade, without enabling serving
   workloads. The new selector requires an admin-tools image containing the
   explicit `migrate core` command; older scripts can still use `migrate up` on
   images that contain both spellings. Wait for migration success before
   enabling the infrastructure-owned Debezium connector against the new
   outbox. Check broker topology and connector readiness, then start workloads
   without opening customer traffic until the expected consumer is attached.

A migration Job and the API do not share Secrets. Optional first-credential
bootstrap has its own DB role and approval; the portable explicit-key profile
requires a separate bootstrap Secret if you opt into it. If both the platform
migration Job and bootstrap are enabled, bootstrap must explicitly name a
Secret distinct from both the runtime and migration Secrets. Bootstrap is not
part of ordinary schema preparation or repeated upgrades.

An operator-supplied event binding may use generic API pod annotations and
Secret references. The [reference serving values](examples/reference-values.yaml)
use the infrastructure-owned Component and a separate Dapr-to-app callback
Secret; they do not set `dapr.enabled` or create Dapr CRs in the platform release. The older `dapr.enabled` chart-managed resources and the
legacy `kaiten-infra` migration hook remain available to existing releases;
do not enable both migration hooks for the same schema. Changing chart
ownership for a live release requires a separate migration plan. The portable
profile and foundation profile do not alter existing release defaults.
