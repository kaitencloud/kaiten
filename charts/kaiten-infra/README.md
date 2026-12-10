# Kaiten reference prerequisites

This is the infrastructure release, not the platform release. The opt-in
[reference profile](examples/reference-values.yaml) is for a **new, internal
Community Edition** installation on Kubernetes 1.34 with the default
`cluster.local` domain, a cluster administrator for the controller stage, a
working dynamic StorageClass (or explicit classes), and a trusted network
boundary for internal PostgreSQL and AMQP traffic. It does not provision storage
classes, public ingress, DNS, public TLS, accounts or Kaiten identity. Use a
separately configured compatible TLS/HA database or broker where required. This
is not a production or data migration procedure. The legacy values and Job
ownership are unchanged; do not convert an existing release to this profile.

## Managed Cloud install and upgrade

The [Cloud infra values](examples/cloud-infra.yaml) opt in to chart-owned ESO and broker bindings. Install in the same namespace as the `kaiten` release. The platform supplies storage, ESO and its scoped store, RabbitMQ and Topology operators, Debezium and Dapr. Use the same Cloud admin-tools as the app: `migrate.image.repository` `ghcr.io/kaitencloud/cloud/admin-tools` at the release's `migrate.image.tag`, or `migrate.image.reference` pinned by digest. The Community admin-tools and `latest` are refused. The chart owns no provider accounts or database server.

Prepare distinct Core and EE databases (empty on a new installation), migration owners, DML-only runtime logins, and a scoped Core replication login. Use PostgreSQL with logical WAL and an endpoint with session affinity. Configure database ownership/DDL privileges, `public` schema access and scoped runtime default grants on objects created by the migrators. The CDC login needs CONNECT, schema USAGE and permission to execute `pg_logical_emit_message` for heartbeats; only the migrator grants it table SELECT. Place the separate DSNs and CDC hostname, database name, password and SSL mode in the provider store. ESO creates the Kubernetes Secrets.

During database provisioning, set a distinct database comment of the form `kaiten-cloud:<uuid>` on each database. Independently attest the database/role, then run the following read-only query as the intended **migration** login to generate each pin. Backups that preserve the markers and OIDs must not be installed with the original pins and credentials. Do not derive pins from pods or unverified Secret references.

```sql
SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    pg_catalog.json_build_array(d.datname::text, d.oid::text,
        pg_catalog.current_schema()::text, current_user::text,
        pg_catalog.shobj_description(d.oid, 'pg_database'))::text, 'UTF8')), 'hex')
FROM pg_catalog.pg_database AS d
WHERE d.datname = pg_catalog.current_database();
```

Set `migrate.coreTargetFingerprint` and `migrate.saasTargetFingerprint` from those independent bindings. Keep a reviewed `cloud.coreBaseline` for initialization; set `migrate.allowCorePending` to reviewed later versions. The same command runs on install and upgrade, rechecks the ledgers under the migration locks and accepts only a known applied Core prefix. EE v3 is verified, not rebuilt; older populated schemas still need separate review. Hook ExternalSecrets are created before the Job supplies both DSNs, and cleaned up after success. The existing outbox publication is checked rather than replaced. Ordinary DB Secrets, the Core exchange/queue and DLQ, and connector storage stay separate from those hooks.

Run `helm upgrade --install kaiten-infra CHART -n NAMESPACE -f cloud-infra.yaml --wait --wait-for-jobs --timeout 15m`. Before applying `kaiten`, read the current-generation RabbitmqCluster replica status, each topology resource’s Ready condition, and DebeziumServer Ready status. Flux uses native health expressions and a dependency at the expected version in [the example](../kaiten/examples/cloud-flux.yaml). On upgrade keep the existing publication, slot, offset volume and active queue. Do not rename or drain them blindly. These gates do not replace a test delivery and a check that offsets advance.

## Chart-owned bindings for existing databases

For an initialized Cloud installation, overlay `examples/cloud-existing-databases.yaml` on `examples/cloud-infra.yaml` and replace every fixture reference and fingerprint. `cloud.enabled: true` with `cloud.existingDatabases: true` creates the same release-native DDL, runtime and CDC ExternalSecrets as managed mode. Each runtime ref must reuse its corresponding attested migration provider property; this preserves the existing credential wiring. Separate runtime/migration credentials belong to the managed profile. Core and EE targets must still be distinct and independently pinned. Only the reviewed `migrate.allowCorePending` versions can run; the existing EE v3 ledger is verified without EE DDL. No marker, role provisioning or initialization is performed.

This mode preserves the configured RabbitMQ topology and Debezium replication settings instead of replacing them with managed defaults. Keep the live queue names, binding policy, storage classes, publication, slot and offset storage. Supply all five CDC provider refs, including `username`; do not set `cdcRole` or `coreBaseline`. The DDL pulls run before the migration Job; runtime pulls are ordinary resources and survive hook cleanup. Do not use inline DSNs or `existingSecret` overrides together with these chart-owned bindings.

## Cloud handoff on existing databases (external bindings)

Enable `migrate.saas.enabled` on this existing infra hook with separate Core and
SaaS migration Secret references and the matching Cloud admin-tools image. Pin
`migrate.coreTargetFingerprint` and `migrate.saasTargetFingerprint` as two distinct,
quoted, lowercase SHA-256 hex strings. Set `migrate.allowCorePending` to the
reviewed Core versions (quoted strings), or omit it if none is pending.

Obtain each pin separately using the read-only query below, through an
independently verified connection to the intended database with the same
migration schema on `search_path` as the Job. Do not derive or refresh pins from
the Job's unverified Secret references. Use PostgreSQL directly or an endpoint
with session affinity for the whole connection, not transaction/statement
pooling. The query needs access to read the existing Goose ledger, not a new
permission or an extension.

```sql
WITH baseline AS (
    SELECT (SELECT CASE WHEN is_applied AND pg_catalog.isfinite(tstamp) THEN tstamp END
            FROM goose_db_version WHERE version_id = 0) AS initialized_at
)
SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    pg_catalog.json_build_array(d.datname::text, d.oid::text,
        pg_catalog.current_schema()::text, b.initialized_at)::text, 'UTF8')), 'hex')
FROM pg_catalog.pg_database AS d CROSS JOIN baseline AS b
WHERE d.datname = pg_catalog.current_database() AND b.initialized_at IS NOT NULL;
```

Require exactly one result per database. Each pin binds the database name and
OID, migration schema and original Goose version-zero timestamp. It does not
contain credentials. A physical copy can preserve all of these identifiers;
keep such copies on separately verified endpoints and never reuse their
migration credentials for the handoff.

The single pre-install/pre-upgrade Job checks both targets and histories before
any writes. It then rechecks Core under Goose's advisory lock on the migration
session, applies approved Core migrations, and takes the SaaS migration lock
to recheck the pinned, existing v3 store without writing to it. Do not enable a
second migration or bootstrap Job, or mount migration credentials in serving
pods. If SaaS verification fails after Core commits, fix the cause and retry;
do not roll back the schema.

## Build or obtain the assembled archive

Use the `kaiten-infra` archive from the chart build, not the bare source chart.
For a source build, `sh charts/kaiten-infra/packaging/assemble.sh OUTPUT_CHART_DIR`
fetches only the exact HTTPS artifacts in [sources.lock](packaging/sources.lock)
and verifies SHA-256. Pass a directory containing those same files as its
second argument for an offline build. Assembly uses Helm, Ruby's YAML library
and `shasum`; use the Helm version pinned in chart CI. `helm package` then
packages **that output directory**. `task test:charts:reference -- ARCHIVE`
checks the complete archive without a cluster. Installation uses no dependency
manager or download hooks. Upstream attributions travel in the archive.

The archive bundles Dapr 1.18.3, cert-manager 1.21.3, the RabbitMQ Cluster
Operator 2.23.3 and Messaging Topology Operator 1.20.6, and Debezium Operator
3.6.0 (its Kubernetes watch and workload/Secret permissions are scoped to the
application namespace). The reference workloads pin PostgreSQL 17.12 bookworm, RabbitMQ 4.2.9
management, and Debezium Server 3.6.0.Final by OCI index digest. Controller
image tags are the exact tags shipped by the verified release artifacts; they
are not evidence of image digests on a particular installation. Chart CI
checks packaging and structure, not installed controller behavior.

## Prepare bindings (same application namespace)

The examples assume namespace `kaiten`, releases `kaiten-infra` and `kaiten`,
Core app ID `kaiten-api`, RabbitMQ exchange `kaiten.events`, and queue
`kaiten-api-kaiten.events` (plus its Core dead-letter binding). Create ordinary
Secrets with your normal secret tooling; put **no password in Helm values or
Git**. With bundled PostgreSQL, all database clients target `kaiten` at
`kaiten-infra-postgres:5432` (`sslmode=disable` only on the trusted reference
network). DSN passwords must encode the exact same password as their raw key.

| Secret | Keys and authority |
| --- | --- |
| `kaiten-postgres-admin` | `password` for `postgres`, used only by the bundled database. |
| `kaiten-runtime-db` | `password` and `postgres-dsn` as `kaiten_runtime`: app DML and read-only schema version. |
| `kaiten-migration-db` | `password` and `KAITEN_DATABASE_CONNECTION_STRING` as `kaiten_migrate`: schema and publication owner, not a superuser. |
| `kaiten-cdc-db` | `hostname`, `dbname`, `username` (`kaiten_cdc`), `password`, `sslmode`: replication and outbox read; no general DDL or application credential. |
| `kaiten-rabbitmq-publisher` | `username`, `password`: Debezium publishes to the Core event exchange only. |
| `kaiten-rabbitmq-subscriber` | `username`, `password`: Dapr binds, consumes, and delivers within the two Core topic names. |
| `kaiten-dapr-callback` | `token`: high-entropy independent inbound sidecar credential. The injector mounts it in Dapr and the platform Pod mounts the same key in Core. |

Use distinct identities/passwords. The init script reads only the four `password`
keys in the database Pod, once, on a new PostgreSQL data directory. Editing a
Secret later **does not rotate an initialized role**. If initdb was interrupted,
the database remains unready unless role initialization completed. Inspect
its PVC and roles; a restart alone does not rerun initialization.

## Install infrastructure, then prepare and start the platform

Pin the explicitly approved kube context on **every** Helm (`--kube-context`)
and Kubernetes (`--context`) call. Use the intended namespace and the same
assembled archive/values across phases. For clusters managed by Flux, give one
HelmRelease ownership of this chart, advance its desired values in the same
order, and enforce the readiness checks below before approving the next
reconcile. Do not create additional Helms or self-approve a production cutover.

1. **Infrastructure — control planes.** Install `kaiten-infra` with the
   reference values (`reference.phase=control-planes`, `debeziumServer.enabled=false`)
   and `--wait`. Check cert-manager's controller, webhook and CA injector
   Deployments and admission (a server-side dry run of an Issuer in the intended
   namespace is stronger than Pod Ready). Check Dapr and Debezium CRDs are
   `Established`; Dapr needs the `Configuration` CRD before its operator can
   read `daprsystem`. Check Debezium Operator availability and PostgreSQL TCP
   readiness. Using the actual client Secrets, verify database, role identity,
   connect privilege, runtime no-DDL, migration ownership and CDC replication
   permission/logical WAL before calling the database ready. Do not use `pg_isready`
   as an authentication test.
2. **Infrastructure — controller webhooks.** Upgrade the *same release* to
   `reference.phase=rabbitmq-controllers` with `--wait`. Check the Dapr operator,
   sidecar injector and Sentry Deployments as well as its trust bundle. Check
   both RabbitMQ operator Deployments in `rabbitmq-system`, the two serving
   `Certificate` resources' `Ready` condition and nonempty `caBundle` on the
   corresponding mutating **and** validating webhook entries. The RabbitMQ
   CRDs must be `Established`. Do not submit RabbitMQ workload CRs if either
   operator's admission is unready.
3. **Infrastructure — durable transport.** Upgrade to `reference.phase=broker`,
   then wait for `RabbitmqCluster/kaiten-infra-rabbitmq` to report
   `AllReplicasReady=True`, and check its AMQP and management Services. Upgrade
   again to `reference.phase=foundation`. Verify `Ready=True` on the two
   Exchanges, Queues, Bindings, Users and Permissions and verify that the exact
   queue/binding and both credentials work, not merely that the CRs exist.
   Check the `rabbitmq-pubsub` Component and retry resources match the platform
   app ID. This is **infrastructure readiness**; no app schema or connector
   exists yet. Publisher confirms alone do not prove routing to a queue.
4. **Platform — prepare without serving.** Install `kaiten` with
   [prepare-core-values.yaml](../kaiten/examples/prepare-core-values.yaml) and a
   matching release's admin-tools image, in the same namespace. Require the
   platform migration Job to succeed. Optional local bootstrap is separate and
   off. Never grant the API role DDL or run the legacy infra migration hook as
   well. Before advancing, verify the runtime DSN can read the migrated schema
   version for the selected image and still cannot create schema objects.
5. **Infrastructure — activate CDC.** Upgrade the ready foundation with
   `debeziumServer.enabled=true` and `reference.schemaCheck.image` set to the
   exact matched `kaiten-admin-tools` image (supports `migrate core version`).
   The blocking `pre-upgrade` Job checks the runtime schema first, prepares the
   Core-only publication and runtime table grants with the migration role
   *only for bundled PostgreSQL* (the runtime role never gets migration ledger
   writes),
   then verifies the publication with the CDC role. The migration, runtime and
   CDC connections must reach the same primary over TCP; the check refuses
   mismatching server endpoints or database identities. With an external database,
   preconfigure the publication with its owner and grant outbox read to the
   separate CDC role. Publish inserts for the entire Core outbox: the gate
   refuses row filters or missing outbox columns. The reference connector
   requires the public schema and skips updates, deletes, and truncates, not
   inserts. The chart never drops/renames a publication or slot and
   never runs app migrations. Do not bypass hooks (`--no-hooks`/`disableHooks`).
   Wait for the DebeziumServer and its generated Deployment, and verify the real
   slot is attached, publisher works and offsets advance. The slot monitor
   alarms before the reference PostgreSQL WAL bound; if a slot is invalidated,
   stop and diagnose under the data policy, rather than resetting or reseeding.
6. **Platform — start serving.** Upgrade `kaiten` with
   [reference-values.yaml](../kaiten/examples/reference-values.yaml) for the
   serving stage, **not** with `--reuse-values` from the preparation stage.
   Set matching versioned API/console and admin images. The reference example
   makes the DML-only API check usage-ledger partition coverage without doing
   partition DDL. Its daily application CronJob uses the migration Secret to
   create partitions. Check the initial runway after schema preparation and
   repair missing months with the [one-shot partition command](../kaiten/README.md#usage-ledger-partitions-with-a-dml-only-api-role)
   before serving. Monitor the CronJob and the runway after install. Verify
   Dapr was injected, token-
   authenticated discovery succeeds, the expected queue has a consumer, and a
   permitted synthetic outbox event reaches Core audit. Verify that failure of
   DB/Secret/schema/connector/consumer prevents declaring the installation
   ready. API Deployment/HTTP readiness alone does not prove event readiness.

### Reuse, upgrades and removal

Disable `reference.postgres.enabled` to supply compatible PostgreSQL and the
three scoped connection Secrets. Disable `rabbitmq.enabled` to reuse a broker;
set `reference.externalRabbitmqHost` (AMQP port 5672) and attest to equivalent
queues, permissions and credentials before activation. Disable the bundled
cert-manager, Dapr, RabbitMQ controllers (as a pair), or Debezium controller
when already installed; don't re-adopt a namespace, CRD or webhook. Disabling
controllers/workloads in an *existing* release is **not** reuse: it can prune
owned resources. Select the ownership layout on the first install and keep
`reference.enabled=true` and the same layout values on every reference upgrade.
Do not reset values back to the legacy profile or use this profile to adopt
an existing release. No gateway profile is selected by this internal example;
for public exposure use your separately approved gateway, auth, DNS and TLS.

A reference upgrade reads the release's `*-reference-state` ConfigMap in its
namespace. The release identity needs `get` access to that ConfigMap. The guard
allows retrying the same phase or advancing by one; it prevents changing
controller ownership, broker or database provisioning mode, and queue identity.
CDC can start only after a separate foundation apply. After activation, do not
change its database binding, replication slot, publication, snapshot mode or
offset identity as part of an ordinary upgrade. The reference connector requires
persistent offset storage. The ConfigMap records **applied intent**, not
readiness: a failed upgrade may leave it ahead of the ready workloads. Inspect
and repair the failed phase before advancing. `helm template --is-upgrade`
validates only the desired values, not installed state.

Do not use `helm rollback` or automatic rollback/remediation for a reference
phase transition: Helm can replay stored manifests without running the template
guard, removing resources or stopping CDC. A switch to legacy values also does
not render the reference guard. Keep the phase and repair forward unless a
separate recovery procedure has been approved.

An application upgrade or uninstall does not remove infrastructure. No step
here authorizes CDC rollback, queue/binding deletion, offset reset, downgrade,
role rotation or infrastructure uninstall. The CRDs and system namespaces in
the bundle are retained, but uninstalling infrastructure can still delete
workloads and topology through their controllers. Take backups and specify a
separate state/adopt/prune procedure. This CE reference stack does not prove
split or unified Cloud delivery retention and must never stand in for either
proof.
