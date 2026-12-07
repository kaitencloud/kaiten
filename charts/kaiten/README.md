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

## Managed Cloud: vendor or fleet

Use the same two releases for install and upgrade: [`kaiten-infra`](../kaiten-infra/README.md#managed-cloud-install-and-upgrade) and `kaiten`. Start from one prepared namespace per installation; the platform provides Gateway/DNS/TLS, ESO, Dapr, RabbitMQ and Debezium controllers and scoped stores. No Kaiten Secret or token is pre-created in Kubernetes, and neither a third release nor chart-staging scripts are needed. Use the matched Cloud images and edit the provider references and digests in [vendor values](examples/cloud-vendor.yaml) or [fleet values](examples/cloud-fleet.yaml).

- **Vendor (authority):** use a bootstrap-only Core login with the DML access needed by the product admin use cases, not a schema owner; mount it only in the pre-hook. Supply the Clerk bootstrap key, the runtime Clerk and target Svix maps, external callback signing keys and the scoped Svix root reader identity. The product hook ensures stable `kaiten-platform-credential`, `kaiten-issued-tokens`, `kaiten-svix` and `kaiten-platform-identity`. It verifies the installed outputs on upgrade without unconditional rotation or catalogue reconvergence. Its Kubernetes permissions are temporary; its issued outputs are durable product state. The platform and zone PushSecrets export only to reserved provider keys, never overwrite an existing value and never delete the provider copy. A synced status alone does not prove a pre-existing destination belongs to this issuer; check the binding via an authenticated probe before cutover.
- **Fleet (client):** use the vendor’s URL and the provider reference exported for the fleet’s zone. The vendor provisions the instance and grant in its declared registrations. The fleet mounts only the fleet Svix key and that zone’s reporting token, never vendor signing keys, issuer or bootstrap outputs. Clerk/JWKS authority is set via the site’s ingress/JWT settings. Optional `cloud.managed.fleet.catalogue` runs the existing importer after ESO inputs are available, using the matched Cloud package’s OpenAPI document and a reviewed fleet key fingerprint.

Run `helm upgrade --install kaiten CHART -n NAMESPACE -f cloud-vendor.yaml --wait --wait-for-jobs --timeout 15m` (or use fleet values) only after infra has migrated and the connector and broker topology are Ready. Check ESO sync, Deployment and Dapr readiness; use a probe for signed callbacks/entitlements. For Flux see [the two HelmReleases](examples/cloud-flux.yaml). The examples are configuration templates, not current release pins.

## Existing Cloud credentials without re-provisioning

An initialized vendor or fleet can use the same two-release layout without changing database users or reissuing product credentials. Enable the infra chart’s `cloud.existingDatabases` mode and the app’s `cloud.existingCredentials` mode. Overlay [vendor](examples/cloud-existing-vendor.yaml) or [fleet](examples/cloud-existing-fleet.yaml) settings on the corresponding Cloud example. Set the Core/EE runtime references to the infra release’s ordinary runtime Secrets. `existingCredentials.secrets` maps new, release-owned Kubernetes names and keys to existing ESO provider references. The vendor-only platform export reads the durable product credential, never overwrites a provider value and never deletes it. Vendor tokens, Svix outputs and their authenticated identity are preserved, not reminted by an upgrade. This mode is for initialized installations, not a fresh install.

The vendor can keep its already-owned `credentialResources` producers, including zone exports; otherwise switch every consumer to newly declared pulls. Do not create an ESO producer under a name owned by another release or replace durable product outputs. Declare both desired HelmReleases in one GitOps change with an app dependency on the exact infra bundle and current-generation readiness. Normal Helm hooks run the guarded migration before the app upgrade. No scheduled window or operator-run staging is required.

Preserve the provider destinations, tokens, databases, broker queues, storage and CDC state. Verify existing export destinations against the durable issuer before rollout: `IfNotExists` does not establish identity. Unused objects retained by Helm policy may remain for a later audit; active consumers must not depend on orphaned producers, and retained exporters must not conflict with the declared wiring. Prune legacy releases only once all required inputs and exports are supplied by the desired charts. Use only a rehearsed compatible rollback; Helm rollback does not reverse schema DDL.

## Cloud preview with externally owned bindings

Cloud is opt-in and requires a matched API, Console and admin-tools. Pin them
to one release with `cloud.images.registry` and `cloud.images.tag`, as each
release tag publishes them: `ghcr.io/kaitencloud/cloud/{api,console,admin-tools}:<version>`.
A deploy moves that tag as it moves a Community image tag. Or pin each image
by digest in `cloud.images.{api,console,adminTools}`, which wins over the
release tag. `latest` is refused. Core and SaaS admin commands use the same
Cloud admin-tools image. The chart checks
references, not whether the images represent the edition or can safely be
published. The application chart still creates no database or credentials.

After prerequisites and Core preparation, either verify the existing SaaS
schema with the dedicated admin CLI, or explicitly select the SaaS migration
stage: `cloud.enabled=true`, `cloud.migrate.enabled=true`, `api.enabled=false`,
and `app.enabled=false`. Name the separate existing Job ServiceAccount and
migration Secret/key in `cloud.migrate`. The ordinary Job runs only
`migrate saas up`. Wait for it to complete before opening either workload;
it has no automatic upgrade hook and does not upgrade existing SaaS v1/v2
databases. Use the existing owner workflow if another release owns schema
preparation. Run only one migration Job against a given SaaS store.

For serving, disable the preparation Job and set the scoped
`cloud.runtimeDatabase.existingSecret` and `existingSecretKey`, separate
from both schema-owner credentials and the Core runtime. Mount no operator
Secret in the API. `cloud.demoStatusEnabled` opts into the read-only route;
it also needs the trusted flag source. These settings do not activate EE
delivery or establish installed PostgreSQL permissions, CDC, queue retention,
or cutover and rollback compatibility.

### Unified Cloud vendor profile

Set `cloud.unifiedSaaS.profile: vendor` only for the KbK authority. Use the
same existing Core and EE stores; keep `cloud.unifiedSaaS.settings.dogfooding.apiUrl`
explicitly pointed at KbK's own public Core API and keep the separate Platform
API URL for the scoped Clerk deletion credential. The default `fleet` profile
continues to reject vendor callback configuration.

Set the existing onboarding and Dogfooding token references in `settings`
and the existing signing, Clerk deletion, and per-zone provider key references
in `vendorSecrets`. The Clerk and Svix directory projections include only the
configured application and environment names. Keep the existing Secret writers
and credential distribution separate from this serving release. The vendor
profile does not render an ExternalSecret, PushSecret, bootstrap Job or migration
Job. Resolve and verify credential ownership before retiring a split release.

The gateway keeps the separate signed callback routes and verification policies;
Clerk deletion also verifies the signature at the serving handler. The EE listener
still has no Dapr subscription. The Core subscription dispatches both Core and EE
handlers in the same process. Enable delivery only after verifying keyed usage
against the authority and fencing the old consumer.

### Cloud Core: pod-local Dapr callbacks

For either split or unified Cloud, with Dapr enabled, set
`api.daprCallbackPort: 3502` (or another unused TCP port in the pod). The API
binds that port only on `127.0.0.1`, and no Service or ingress publishes it.
The Core, Platform and unified SaaS HTTP listeners do not serve these callbacks.
Keep the Dapr 1.18.3 injector and Configuration CRD enabled. Dapr's local
HTTP/gRPC APIs bind to loopback, its kubelet health port is unchanged, and the
chart selects a dedicated Configuration that denies all inbound service
invocation on the internal gRPC server. Pubsub subscription discovery,
callbacks, and app health still use the local app channel. Do not replace the
chart-owned Dapr annotations; a custom Dapr Configuration or inbound service
invocation is not supported in this mode.

When opting in, remove both `api.daprCallbackSecret` and
`api.podAnnotations[dapr.io/app-token-secret]` from the values. Do not remove
an existing Secret as part of this change. With the port unset or zero,
unified SaaS still requires the previous shared Core listener with a matching
callback Secret reference and annotation. The retained SaaS process has its
own callback configuration; this does not change it or CE.

Keep the existing Core Dapr app ID and RabbitMQ Component. For the paired
Cloud split release, include `saas-api` in the Core release’s `dapr.extraScopes`:
the Component and bounded inbound retry policy then include that sidecar.
Remove the scope when retiring the split consumer. Both unified and this
split configuration require `cloud.retainCDCDeadLetters: true`, which stops
Core from draining dead letters. The chart does not create the queue. Before
switching, verify the durable binding to `kaiten.events.dlq`, effective retry
policy, and absence of a draining consumer. Also check that the new sidecar
is ready, the existing Core queue has a consumer, and service invocation to
the local sidecar is denied.

Loopback isolates the pod, not containers within it. Treat processes sharing
the pod network namespace, Kubernetes access that can enter it, and publishers
with access to the CDC broker as trusted.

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
