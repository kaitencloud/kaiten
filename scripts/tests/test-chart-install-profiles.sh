#!/bin/sh
# Offline rendering only: no kube context, Jobs or databases are used.
set -eu
cd "$(dirname "$0")/../.."
render=$(mktemp -d "${TMPDIR:-/tmp}/kaiten-chart-profiles.XXXXXX")
trap 'rm -rf "$render"' EXIT
trap 'exit 1' HUP INT TERM

helm template kaiten charts/kaiten -f charts/kaiten/examples/portable-values.yaml > "$render/portable"
! grep -Eq '^kind: (Job|CronJob|Component|Resiliency|RabbitmqCluster|DebeziumServer|HTTPRoute|Gateway|CustomResourceDefinition)$' "$render/portable" || exit 1
grep -Fq 'name: "kaiten-runtime-db"' "$render/portable"
grep -Fq 'key: "postgres-dsn"' "$render/portable"
grep -Fq 'KAITEN_USAGE_LEDGER_EXTERNAL_PARTITIONS' "$render/portable"
helm template kaiten charts/kaiten -f charts/kaiten/examples/portable-values.yaml \
    --show-only templates/api/deployment.yaml > "$render/api"
! grep -q '^ *envFrom:' "$render/api" || exit 1
helm template kaiten charts/kaiten --set-string api.secret.databaseConnectionString=postgresql://example.invalid/kaiten > "$render/dsn"
grep -Fq 'KAITEN_DATABASE_CONNECTION_STRING: "postgresql://example.invalid/kaiten"' "$render/dsn"

helm template kaiten-infra charts/kaiten-infra -f charts/kaiten-infra/examples/foundation-values.yaml > "$render/foundation"
grep -q '^kind: RabbitmqCluster$' "$render/foundation"
grep -q '^kind: Queue$' "$render/foundation"
! grep -Eq '^kind: (Job|DebeziumServer)$' "$render/foundation" || exit 1
# The free-disk alarm sits below the 2Gi volume, not at the operator's 2GB.
grep -Fxq '      disk_free_limit.absolute = 500MB' "$render/foundation"
helm template kaiten-infra charts/kaiten-infra -f charts/kaiten-infra/examples/foundation-values.yaml \
    --set-string rabbitmq.diskFreeLimit= --show-only templates/rabbitmq-cluster.yaml > "$render/disk-limit"
! grep -Fq 'disk_free_limit' "$render/disk-limit" || exit 1
grep -Fxq '      loopback_users = none' "$render/disk-limit"
helm template kaiten charts/kaiten -f charts/kaiten/examples/prepare-core-values.yaml \
    --set-string api.image.tag=26.01.1 > "$render/prepare"
[ "$(grep -c '^kind: Job$' "$render/prepare")" -eq 1 ]
! grep -Eq '^kind: (Deployment|DebeziumServer|RabbitmqCluster|Component)$' "$render/prepare" || exit 1
grep -Fq 'args: ["migrate", "core", "up"]' "$render/prepare"
grep -Fq '"helm.sh/hook": pre-install,pre-upgrade' "$render/prepare"
grep -Fq 'automountServiceAccountToken: false' "$render/prepare"
grep -Fq 'image: "ghcr.io/kaitencloud/admin-tools:26.01.1"' "$render/prepare"
grep -Fq 'name: "kaiten-migration-db"' "$render/prepare"

must_fail() {
    message=$1
    shift
    if helm template kaiten charts/kaiten "$@" > "$render/refusal" 2>&1; then
        echo "helm unexpectedly accepted: $*" >&2
        exit 1
    fi
    grep -Fq "$message" "$render/refusal" || { cat "$render/refusal" >&2; exit 1; }
}
must_fail 'requires migrate.database.existingSecret and existingSecretKey' --set migrate.enabled=true
must_fail 'must not be the API runtime Secret' --set migrate.enabled=true \
    --set-string migrate.database.existingSecret=kaiten-runtime-db \
    --set-string api.secret.existingSecret=kaiten-runtime-db
must_fail 'usageLedgerPartitions.database.existingSecret' --set usageLedgerPartitions.enabled=true
must_fail 'must not reuse an API runtime, callback or bootstrap Secret' -f charts/kaiten/examples/portable-values.yaml \
    --set usageLedgerPartitions.enabled=true --set-string usageLedgerPartitions.database.existingSecret=kaiten-runtime-db
must_fail 'must not reuse an API runtime, callback or bootstrap Secret' -f charts/kaiten/examples/reference-values.yaml \
    --set-string usageLedgerPartitions.database.existingSecret=kaiten-dapr-callback
must_fail 'must not reuse an API runtime, callback or bootstrap Secret' -f charts/kaiten/examples/reference-values.yaml \
    --set-string bootstrap.platformCredential.databaseSecret.name=kaiten-migration-db
must_fail 'requires api.env.KAITEN_USAGE_LEDGER_EXTERNAL_PARTITIONS=true' --set usageLedgerPartitions.enabled=true \
    --set-string usageLedgerPartitions.database.existingSecret=kaiten-migration-db
must_fail 'do not override KAITEN_USAGE_LEDGER_EXTERNAL_PARTITIONS in api.extraEnv' -f charts/kaiten/examples/reference-values.yaml \
    --set-json 'api.extraEnv=[{"name":"KAITEN_USAGE_LEDGER_EXTERNAL_PARTITIONS","value":"false"}]'
must_fail 'api.secret.existingSecretKey requires api.secret.existingSecret' --set-string api.secret.existingSecretKey=postgres-dsn
must_fail 'databaseSecret.name must name a separate admin Secret' \
    -f charts/kaiten/examples/portable-values.yaml --set bootstrap.platformCredential.enabled=true
for bootstrap_secret in '' kaiten-runtime-db kaiten-migration-db; do
    must_fail 'must be explicit and distinct from API runtime and migration Secrets' \
        -f charts/kaiten/examples/prepare-core-values.yaml --set bootstrap.platformCredential.enabled=true \
        --set-string api.secret.existingSecret=kaiten-runtime-db \
        --set-string bootstrap.platformCredential.databaseSecret.name="$bootstrap_secret"
done
helm template kaiten charts/kaiten -f charts/kaiten/examples/prepare-core-values.yaml \
    --set bootstrap.platformCredential.enabled=true --set bootstrap.platformCredential.noExpiry=true \
    --set-string api.secret.existingSecret=kaiten-runtime-db \
    --set-string bootstrap.platformCredential.name=test-platform --set-string bootstrap.platformCredential.scopes=read:instances \
    --set-string bootstrap.platformCredential.databaseSecret.name=kaiten-bootstrap-db \
    --set-string bootstrap.platformCredential.secret.name=platform-token > "$render/bootstrap"
grep -Fq 'kaiten-bootstrap-db' "$render/bootstrap"
grep -Fq 'kaiten-migration-db' "$render/bootstrap"

helm template kaiten-infra charts/kaiten-infra \
    --set migrate.database.existingSecret=legacy-ddl \
    --set debeziumServer.database.existingSecret=legacy-cdc \
    --set-string debeziumServer.replication.schemaInclude=legacy \
    --set-string debeziumServer.replication.skippedOperations=c > "$render/legacy"
grep -q '^kind: DebeziumServer$' "$render/legacy"
grep -Fq 'schema.include.list: "legacy"' "$render/legacy"
grep -Fq 'skipped.operations: "c"' "$render/legacy"
grep -q '^kind: Job$' "$render/legacy"
grep -Fq 'args: ["migrate", "up"]' "$render/legacy"
! grep -Eq 'SAAS_API_DATABASE_CONNECTION_STRING|target-fingerprint' "$render/legacy" || exit 1

# Same infra hook for the Cloud handoff; only that Job receives both refs.
core_pin=$(printf '%064d' 1)
saas_pin=$(printf '%064d' 2)
cloud_infra() {
    helm template kaiten-infra charts/kaiten-infra -n fixture \
        --set migrate.database.existingSecret=fixture-core-ddl \
        --set debeziumServer.enabled=false --set migrate.saas.enabled=true \
        --set migrate.saas.existingSecret=fixture-ee-ddl --set migrate.saas.existingSecretKey=ddl-dsn \
        --set-string migrate.coreTargetFingerprint="$core_pin" \
        --set-string migrate.saasTargetFingerprint="$saas_pin" "$@"
}
cloud_infra --set-string 'migrate.allowCorePending[0]=20261201094500' > "$render/cloud-infra"
[ "$(grep -c '^kind: Job$' "$render/cloud-infra")" -eq 1 ]
for literal in '"helm.sh/hook": pre-install,pre-upgrade' 'name: kaiten-infra-migrate' \
    '- cloud-up' '--allow-core-pending=20261201094500' 'name: "fixture-core-ddl"' \
    "--core-target-fingerprint=$core_pin" "--saas-target-fingerprint=$saas_pin" \
    'name: "fixture-ee-ddl"' 'key: "ddl-dsn"'; do
    grep -Fq -- "$literal" "$render/cloud-infra"
done
if helm template kaiten-infra charts/kaiten-infra --set migrate.database.existingSecret=fixture-core-ddl \
    --set debeziumServer.enabled=false --set migrate.saas.enabled=true > "$render/rejected-cloud-infra" 2>&1; then
    echo 'FAIL: Cloud hook accepted a missing SaaS migration Secret reference' >&2
    exit 1
fi
grep -Fq 'requires the existing Core and SaaS migration Secret references' "$render/rejected-cloud-infra"
must_fail_cloud_infra() {
    message=$1
    shift
    if cloud_infra "$@" > "$render/rejected-cloud-infra" 2>&1; then
        echo "FAIL: Cloud hook unexpectedly accepted: $*" >&2
        exit 1
    fi
    grep -Fq "$message" "$render/rejected-cloud-infra" || { cat "$render/rejected-cloud-infra" >&2; exit 1; }
}
for pin in migrate.coreTargetFingerprint migrate.saasTargetFingerprint; do
    for invalid in '' not-a-hash; do
        must_fail_cloud_infra "requires $pin as a 64-character lowercase SHA-256 hex string" \
            --set-string "$pin=$invalid"
    done
done
must_fail_cloud_infra 'requires distinct Core and SaaS target fingerprints' \
    --set-string migrate.saasTargetFingerprint="$core_pin"
must_fail_cloud_infra 'target fingerprints are only used by the Cloud migration hook' --set migrate.saas.enabled=false
# Cloud preview references synthetic images and Secret names only. A plain
# SaaS Job and the serving deployments are mutually exclusive profiles.
api_image="registry.invalid/cloud/api@sha256:$(printf '%064d' 1)"
app_image="registry.invalid/cloud/console@sha256:$(printf '%064d' 2)"
admin_image="registry.invalid/cloud/admin@sha256:$(printf '%064d' 3)"
cat > "$render/cloud-values.yaml" <<EOF
cloud:
  enabled: true
  images:
    api: "$api_image"
    console: "$app_image"
    adminTools: "$admin_image"
  runtimeDatabase:
    existingSecret: fixture-saas-runtime
    existingSecretKey: runtime-dsn
  migrate:
    database:
      existingSecret: fixture-saas-migrate
      existingSecretKey: migration-dsn
    serviceAccountName: fixture-saas-migration
EOF
helm template kaiten charts/kaiten -f charts/kaiten/examples/portable-values.yaml \
    -f "$render/cloud-values.yaml" --set cloud.demoStatusEnabled=true > "$render/cloud-serve"
grep -Fq "image: \"$api_image\"" "$render/cloud-serve"
grep -Fq "image: \"$app_image\"" "$render/cloud-serve"
grep -Fq 'name: "fixture-saas-runtime"' "$render/cloud-serve"
grep -Fq 'key: "runtime-dsn"' "$render/cloud-serve"
grep -Fq 'name: KAITEN_EE_DEMO_STATUS_ENABLED' "$render/cloud-serve"
! grep -Eq '^kind: Job$|fixture-saas-migrate|registry.invalid/cloud/admin' "$render/cloud-serve" || exit 1
! grep -Eq 'SAAS_API_DATABASE_CONNECTION_STRING|KAITEN_EE_DEMO_STATUS_ENABLED' "$render/portable" || exit 1

helm template kaiten charts/kaiten -f charts/kaiten/examples/prepare-core-values.yaml \
    -f "$render/cloud-values.yaml" --set cloud.migrate.enabled=true > "$render/cloud-prepare"
[ "$(grep -Fc "image: \"$admin_image\"" "$render/cloud-prepare")" -eq 2 ]
grep -Fq 'args: ["migrate", "core", "up"]' "$render/cloud-prepare"
grep -Fq 'args: ["migrate", "saas", "up"]' "$render/cloud-prepare"
helm template kaiten charts/kaiten -f "$render/cloud-values.yaml" \
    --set cloud.migrate.enabled=true,api.enabled=false,app.enabled=false \
    --show-only templates/migrations/saas-job.yaml > "$render/saas-prepare"
grep -Fq 'name: "fixture-saas-migrate"' "$render/saas-prepare"
grep -Fq 'key: "migration-dsn"' "$render/saas-prepare"
grep -Fq 'serviceAccountName: "fixture-saas-migration"' "$render/saas-prepare"
grep -Fq 'automountServiceAccountToken: false' "$render/saas-prepare"
! grep -Eq 'helm.sh/hook|fixture-saas-runtime|name: KAITEN_DATABASE_CONNECTION_STRING|^kind: Deployment$' "$render/saas-prepare" || exit 1

must_fail 'require cloud.enabled=true' --set cloud.migrate.enabled=true
must_fail 'must be a digest-pinned Cloud image reference' -f "$render/cloud-values.yaml" --set-string cloud.images.api=example.invalid/api:latest
must_fail 'three distinct API, console and admin images' -f "$render/cloud-values.yaml" --set-string cloud.images.api="$app_image"
# Or one Cloud release by its tag, which a deploy moves like any image tag.
release_images='cloud.images.api=,cloud.images.console=,cloud.images.adminTools=,cloud.images.registry=registry.invalid/cloud,cloud.images.tag=26.12.0-rc.1'
helm template kaiten charts/kaiten -f charts/kaiten/examples/portable-values.yaml \
    -f "$render/cloud-values.yaml" --set-string "$release_images" > "$render/cloud-release"
grep -Fq 'image: "registry.invalid/cloud/api:26.12.0-rc.1"' "$render/cloud-release"
grep -Fq 'image: "registry.invalid/cloud/console:26.12.0-rc.1"' "$render/cloud-release"
helm template kaiten charts/kaiten -f charts/kaiten/examples/prepare-core-values.yaml \
    -f "$render/cloud-values.yaml" --set cloud.migrate.enabled=true --set-string "$release_images" > "$render/cloud-release-prepare"
[ "$(grep -Fc 'image: "registry.invalid/cloud/admin-tools:26.12.0-rc.1"' "$render/cloud-release-prepare")" -eq 2 ]
must_fail 'cloud.images.tag must name one Cloud release' -f "$render/cloud-values.yaml" \
    --set-string "$release_images" --set-string cloud.images.tag=latest
must_fail 'cloud.images.registry and cloud.images.tag are set together' -f "$render/cloud-values.yaml" \
    --set-string "$release_images" --set-string cloud.images.registry=
must_fail 'cloud.images.api must be a digest-pinned Cloud image reference, or set cloud.images.registry' \
    -f "$render/cloud-values.yaml" --set-string cloud.images.api=
must_fail 'Cloud API requires a dedicated runtime database Secret and key' -f "$render/cloud-values.yaml" \
    --set cloud.demoStatusEnabled=true --set-string cloud.runtimeDatabase.existingSecret=
helm template kaiten charts/kaiten -f "$render/cloud-values.yaml" \
    --set-string cloud.runtimeDatabase.existingSecret= > "$render/cloud-core-only"
! grep -Eq 'SAAS_API_DATABASE_CONNECTION_STRING|KAITEN_EE_DEMO_STATUS_ENABLED' "$render/cloud-core-only" || exit 1
must_fail 'is a preparation stage' -f "$render/cloud-values.yaml" --set cloud.migrate.enabled=true
must_fail 'Secrets must be distinct' -f "$render/cloud-values.yaml" --set-string cloud.runtimeDatabase.existingSecret=fixture-saas-migrate
must_fail 'Secrets must be distinct' -f "$render/cloud-values.yaml" --set-string api.secret.existingSecret=fixture-saas-runtime
must_fail 'separate existing ServiceAccount' -f "$render/cloud-values.yaml" \
    --set cloud.migrate.enabled=true,api.enabled=false,app.enabled=false,cloud.migrate.serviceAccountName=default
must_fail 'do not set it in api.extraEnv' -f "$render/cloud-values.yaml" \
    --set-json 'api.extraEnv=[{"name":"SAAS_API_DATABASE_CONNECTION_STRING","value":"synthetic-override"}]'
cat > "$render/shared-callback-values.yaml" <<'EOF'
api:
  daprCallbackSecret: fixture-dapr-callback
  podAnnotations:
    dapr.io/app-token-secret: fixture-dapr-callback
EOF
cat > "$render/unified-values.yaml" <<'EOF'
api:
  middlewares:
    jwt:
      jwksUrl: https://fixture.example.invalid/.well-known/jwks.json
dapr:
  enabled: true
cloud:
  retainCDCDeadLetters: true
  unifiedSaaS:
    enabled: true
    settings:
      externalSecrets: {enabled: false}
      bootstrap: {enabled: false}
      onboarding: {enabled: false}
      kaitenAPIURL: https://fixture.example.invalid/api
      svixApiKey: {existingSecret: fixture-svix, key: apiKey}
      svixSigning:
        webhooks: {enabled: false}
        clerkWebhook: {enabled: false}
      dogfooding:
        apiUrl: https://control.example.invalid/api
        tokenSecretName: fixture-saas-dogfooding
        tokenSecretKey: token
EOF
render_unified() {
    helm template kaiten charts/kaiten -f "$render/cloud-values.yaml" -f "$render/unified-values.yaml" "$@"
}
must_fail_unified() {
    message=$1
    shift
    must_fail "$message" -f "$render/cloud-values.yaml" -f "$render/unified-values.yaml" "$@"
}
must_fail_unified 'requires Core API and protected Dapr callbacks'
render_unified -f "$render/shared-callback-values.yaml" > "$render/unified-shared"
grep -Fq 'name: KAITEN_DAPR_CALLBACK_TOKEN' "$render/unified-shared"
grep -Fq 'dapr.io/app-port: "3000"' "$render/unified-shared"
! grep -Eq 'KAITEN_EE_DAPR_CALLBACK_PORT|^kind: Configuration$' "$render/unified-shared" || exit 1
must_fail_unified 'must match the sidecar' -f "$render/shared-callback-values.yaml" --set api.daprCallbackSecret=other-token
must_fail_unified 'requires a port distinct' -f "$render/shared-callback-values.yaml" --set cloud.unifiedSaaS.settings.service.port=3000

render_unified --set api.daprCallbackPort=3502 > "$render/unified"
grep -Fq 'dapr.io/app-port: "3502"' "$render/unified"
grep -Fq 'dapr.io/app-channel-address: "127.0.0.1"' "$render/unified"
grep -Fq 'dapr.io/app-protocol: "http"' "$render/unified"
grep -Fq 'dapr.io/sidecar-listen-addresses: "127.0.0.1"' "$render/unified"
grep -Fq 'dapr.io/enable-app-health-check: "true"' "$render/unified"
grep -Fq 'dapr.io/app-health-check-path: "/dapr/healthz"' "$render/unified"
grep -Fq 'dapr.io/disable-init-endpoints: "config"' "$render/unified"
grep -Fq 'dapr.io/config: "kaiten-api-dapr-local"' "$render/unified"
grep -Fq '  name: kaiten-api-dapr-local' "$render/unified"
grep -Fq '    defaultAction: deny' "$render/unified"
[ "$(grep -c '^kind: Configuration$' "$render/unified")" -eq 1 ]
[ "$(grep -c '"3502"' "$render/unified")" -eq 2 ] # app-port and callback env only
awk '/name: KAITEN_EE_DAPR_CALLBACK_PORT$/ { getline; if ($2 == "\"3502\"") ok=1 }; END { exit !ok }' "$render/unified"
! grep -Eq 'KAITEN_DAPR_CALLBACK_TOKEN|dapr.io/app-token-secret|fixture-dapr-callback|[[:space:]](port|targetPort|containerPort): 3502' "$render/unified" || exit 1
grep -Fq '  - "kaiten-api"' "$render/unified"
[ "$(grep -c '^kind: Deployment$' "$render/unified")" -eq 2 ]
[ "$(grep -c '^kind: Component$' "$render/unified")" -eq 1 ]
grep -Fq 'dapr.io/app-id: "kaiten-api"' "$render/unified"
grep -Fq 'name: KAITEN_EE_UNIFIED_SAAS' "$render/unified"
grep -Fq 'name: KAITEN_EE_RETAIN_CDC_DEAD_LETTERS' "$render/unified"
! grep -Fq 'name: SAAS_API_IDEMPOTENT_WEBHOOK_BILLING' "$render/unified" || exit 1
grep -Fq 'name: kaiten-ee-http' "$render/unified"
grep -Fq 'targetPort: saas-http' "$render/unified"
grep -Fq 'secretName: "fixture-saas-dogfooding"' "$render/unified"
! grep -Eq '^kind: (Job|CronJob|ExternalSecret|PushSecret)$|--serve-retained-saas|dapr.io/app-id: "saas-api"' "$render/unified" || exit 1
must_fail 'api.daprCallbackPort requires the Cloud Core API with Dapr enabled' --set api.daprCallbackPort=3502
must_fail_unified 'api.daprCallbackPort requires the Cloud Core API with Dapr enabled' --set api.daprCallbackPort=3502,dapr.enabled=false
helm template kaiten charts/kaiten -f "$render/cloud-values.yaml" -f charts/kaiten/examples/portable-values.yaml \
    --set cloud.retainCDCDeadLetters=true,dapr.enabled=true,api.daprCallbackPort=3502,'dapr.extraScopes={saas-api}' > "$render/split-keyed"
grep -Fq 'dapr.io/app-port: "3502"' "$render/split-keyed"
grep -Fq 'dapr.io/config: "kaiten-api-dapr-local"' "$render/split-keyed"
grep -Fq 'name: KAITEN_EE_RETAIN_CDC_DEAD_LETTERS' "$render/split-keyed"
for kind in Component Resiliency; do
    # Merely finding the app ID in the Component does not prove it retries.
    awk -v kind="$kind" '$0 == "---" { keep=0 } $0 == "kind: " kind { keep=1 } keep' "$render/split-keyed" > "$render/split-$kind"
    grep -Fxq '  - "saas-api"' "$render/split-$kind"
done
grep -Fq 'retry: cdcRedelivery' "$render/split-Resiliency"
awk '$0 == "---" { keep=0 } $0 == "kind: Resiliency" { keep=1 } keep' "$render/unified" > "$render/unified-Resiliency"
! grep -Fxq '  - "saas-api"' "$render/unified-Resiliency" || exit 1
grep -Fq 'name: "kaiten-runtime-db"' "$render/split-keyed"
! grep -Eq 'KAITEN_DAPR_CALLBACK_TOKEN|dapr.io/app-token-secret|name: KAITEN_EE_UNIFIED_SAAS' "$render/split-keyed" || exit 1
# The console still uses envFrom; the keyed API must not.
awk '$0 == "---" { api=0 } $0 == "# Source: kaiten/templates/api/deployment.yaml" { api=1 } api' "$render/split-keyed" > "$render/split-keyed-api"
grep -Fq 'name: KAITEN_DATABASE_CONNECTION_STRING' "$render/split-keyed-api"
! grep -Eq '^ *envFrom:' "$render/split-keyed-api" || exit 1
must_fail 'Cloud split SaaS requires dead-letter retention on Core' -f "$render/cloud-values.yaml" \
    --set api.daprCallbackPort=3502,dapr.enabled=true,'dapr.extraScopes={saas-api}'
for retries in 0 -1; do
    must_fail 'Cloud split SaaS requires a positive, bounded CDC retry count' -f "$render/cloud-values.yaml" \
        --set cloud.retainCDCDeadLetters=true,api.daprCallbackPort=3502,dapr.enabled=true,'dapr.extraScopes={saas-api}',dapr.cdc.retry.maxRetries="$retries"
done
must_fail 'Cloud owns KAITEN_DAPR_CALLBACK_TOKEN' -f "$render/cloud-values.yaml" \
    --set api.daprCallbackPort=3502,dapr.enabled=true --set-string api.env.KAITEN_DAPR_CALLBACK_TOKEN=fixture-override
must_fail_unified 'mutually exclusive' -f "$render/shared-callback-values.yaml" --set api.daprCallbackPort=3502
must_fail_unified 'or scope the broker to saas-api' --set api.daprCallbackPort=3502,'dapr.extraScopes={saas-api}'
must_fail_unified 'requires retention on a verified existing' --set api.daprCallbackPort=3502,cloud.retainCDCDeadLetters=false

cat > "$render/vendor-values.yaml" <<'EOF'
cloud:
  unifiedSaaS:
    profile: vendor
    vendorSecrets:
      onboardingSigning: {name: fixture-onboarding, key: onboarding-signature}
      webhookSigning: {name: fixture-verifiers, key: webhook-signature}
      clerkWebhookSigning: {name: fixture-verifiers, key: clerk-signature}
      clerkDeletion: {name: fixture-deleter, key: platform-token}
      clerkApplications: fixture-clerk-applications
      svixEnvironments: fixture-svix-environments
    settings:
      kaitenPlatformAPIURL: http://kaiten-api:3001/api
      dogfooding:
        apiUrl: https://fixture.example.invalid/api
      onboarding:
        enabled: true
        checkoutZoneSlug: fixture-zone
        tokenSecretName: fixture-issued-tokens
        tokenSecretKey: onboarding
      clerk:
        applications: [{name: fixture-clerk-app}]
        deleteToken: {enabled: true}
      svixEnvironments:
        environments: [{name: fixture-svix-env}]
      svixSigning:
        webhooks: {enabled: true}
        clerkWebhook: {enabled: true}
      ingress:
        enabled: true
        host: fixture.example.invalid
        gatewayName: fixture-gateway
        gatewayNamespace: fixture-ingress
        kaitenApi:
          service: {name: kaiten-api, port: 3000}
        middlewares:
          jwt: {enabled: true, jwksUrl: https://fixture.example.invalid/.well-known/jwks.json}
EOF
render_unified --set api.daprCallbackPort=3502 -f "$render/vendor-values.yaml" > "$render/vendor"
[ "$(grep -c '^kind: Deployment$' "$render/vendor")" -eq 2 ]
[ "$(grep -c '^kind: Component$' "$render/vendor")" -eq 1 ]
for value in 'name: KAITEN_EE_UNIFIED_SAAS_PROFILE' 'name: kaiten-ee-http-onboarding' 'value: "/onboarding"'     'name: kaiten-ee-http-clerk-webhooks' 'value: "/webhooks/clerk"' 'name: kaiten-ee-http-webhooks'     'name: "fixture-verifiers"' 'secretName: "fixture-deleter"' 'key: "onboarding-signature"'     'path: "fixture-clerk-app"' 'path: "fixture-svix-env"' 'onboardingSigningSecret' 'failOpen: false'; do
    grep -Fq "$value" "$render/vendor"
done
! grep -Eq '^kind: (Job|CronJob|Secret|ExternalSecret|PushSecret)$|--serve-retained-saas|dapr.io/app-id: "saas-api"|value: "/dapr' "$render/vendor" || exit 1
! grep -Eq 'KAITEN_EE_UNIFIED_SAAS_PROFILE|saas-onboarding-token|saas-signing' "$render/unified" || exit 1
must_fail_unified 'unified fleet profile does not support vendor callbacks' -f "$render/vendor-values.yaml"     --set api.daprCallbackPort=3502,cloud.unifiedSaaS.profile=fleet
must_fail_unified 'unified vendor requires a pod-local Dapr callback port' -f "$render/vendor-values.yaml" -f "$render/shared-callback-values.yaml"
must_fail_unified 'requires an existing Secret name and key for onboardingSigning' -f "$render/vendor-values.yaml"     --set api.daprCallbackPort=3502,cloud.unifiedSaaS.vendorSecrets.onboardingSigning.key=
must_fail_unified 'must not provision' -f "$render/vendor-values.yaml"     --set api.daprCallbackPort=3502,cloud.unifiedSaaS.settings.bootstrap.enabled=true
must_fail_unified 'must use its own KbK control-plane API' -f "$render/vendor-values.yaml"     --set api.daprCallbackPort=3502,cloud.unifiedSaaS.settings.dogfooding.apiUrl=https://other.example.invalid/api
must_fail_unified 'Cloud owns KAITEN_EE_UNIFIED_SAAS_PROFILE' -f "$render/vendor-values.yaml"     --set api.daprCallbackPort=3502,api.env.KAITEN_EE_UNIFIED_SAAS_PROFILE=fleet
for port in 3000 3001 8080 3500 3501 50001 50002 9090; do
    must_fail_unified 'Dapr loopback port conflict' --set api.daprCallbackPort="$port"
done
must_fail_unified 'must be a valid TCP port' --set api.daprCallbackPort=65536
must_fail_unified 'must be a valid TCP port' --set-string api.daprCallbackPort=loopback
must_fail_unified 'Dapr loopback port conflict' --set api.daprCallbackPort=3502 \
    --set-string 'api.podAnnotations.dapr\.io/internal-grpc-port=3502'
for key in enabled app-id app-port app-channel-address app-protocol sidecar-listen-addresses config app-token-secret disable-init-endpoints app-health-check-path; do
    must_fail_unified "Dapr loopback mode owns dapr.io/$key" --set api.daprCallbackPort=3502 \
        --set-string "api.podAnnotations.dapr\.io/$key=fixture-override"
done
must_fail_unified 'Cloud owns KAITEN_EE_DAPR_CALLBACK_PORT' --set api.daprCallbackPort=3502,api.env.KAITEN_EE_DAPR_CALLBACK_PORT=3503
must_fail_unified 'Cloud owns KAITEN_API_PORT' --set api.daprCallbackPort=3502,api.env.KAITEN_API_PORT=3502
render_unified --set api.daprCallbackPort=8891 --set-string 'api.podAnnotations.dapr\.io/internal-grpc-port=50003' > "$render/unified-custom"
grep -Fq 'dapr.io/app-port: "8891"' "$render/unified-custom"
grep -Fq 'dapr.io/internal-grpc-port: "50003"' "$render/unified-custom"

# Split fleet handoff keeps operator hooks off. An intentional operator run
# uses the archiving reconciler, not the scoped upsert-only command below.
render_split_fleet() {
    helm template saas-api charts/kaiten --set api.enabled=false,app.enabled=false,ingress.enabled=false,dapr.enabled=false \
        --set cloud.enabled=true,cloud.retainedSaaS.enabled=true \
        --set-string "cloud.images.api=$api_image,cloud.images.console=$app_image,cloud.images.adminTools=$admin_image" \
        --set cloud.retainedSaaS.settings.bootstrap.enabled=false,cloud.retainedSaaS.settings.onboarding.enabled=false \
        --set-string cloud.retainedSaaS.settings.kaitenAPIURL=https://api.example.invalid/api \
        --set-string cloud.retainedSaaS.settings.externalSecrets.secretStoreRef.name=fixture,cloud.retainedSaaS.settings.externalSecrets.path=fixture \
        --set-string cloud.retainedSaaS.settings.svixApiKey.existingSecret=fixture-svix,cloud.retainedSaaS.settings.dogfooding.tokenSecretName=fixture-dogfooding \
        "$@"
}
render_split_fleet > "$render/split-serving"
! grep -q '^kind: Job$' "$render/split-serving" || exit 1
render_split_fleet --set cloud.retainedSaaS.runHooks=true > "$render/split-hooks"
[ "$(grep -c '^kind: Job$' "$render/split-hooks")" -eq 2 ]
grep -Fq 'args: ["migrate", "saas", "up"]' "$render/split-hooks"
grep -Fq 'args: ["svix-reconcile-event-types"]' "$render/split-hooks"
grep -Fq '"helm.sh/hook": post-install,post-upgrade' "$render/split-hooks"

cat > "$render/catalogue-values.yaml" <<EOF
api:
  enabled: false
app:
  enabled: false
cloud:
  svixCatalogue:
    enabled: true
    serviceAccountName: fixture-catalogue-owner
    origin: https://api.eu.svix.com
    specConfigMap: fixture-openapi
    specSHA256: "$(printf '%064d' 4)"
    keySecret: fixture-svix-catalogue
    keySHA256: "$(printf '%064d' 5)"
EOF
helm template kaiten charts/kaiten -f "$render/cloud-values.yaml" \
    -f "$render/catalogue-values.yaml" > "$render/catalogue"
[ "$(grep -c '^kind: Job$' "$render/catalogue")" -eq 1 ]
grep -Fq "image: \"$admin_image\"" "$render/catalogue"
grep -Fq 'backoffLimit: 0' "$render/catalogue"
grep -Fq 'automountServiceAccountToken: false' "$render/catalogue"
grep -Fq 'serviceAccountName: "fixture-catalogue-owner"' "$render/catalogue"
grep -Fq 'secretName: "fixture-svix-catalogue"' "$render/catalogue"
grep -Fq -- '- svix-import-event-types' "$render/catalogue"
[ "$(grep -c '^kind:' "$render/catalogue")" -eq 1 ]
! grep -Eq 'helm.sh/hook|fixture-saas-runtime|fixture-saas-migrate|DATABASE_CONNECTION_STRING' "$render/catalogue" || exit 1
must_fail 'require cloud.enabled=true' -f "$render/catalogue-values.yaml"
must_fail 'is a separate operator phase' -f "$render/cloud-values.yaml" -f "$render/catalogue-values.yaml" --set api.enabled=true
for enabled in cloud.migrate.enabled dapr.enabled; do
    must_fail 'is a separate operator phase' -f "$render/cloud-values.yaml" -f "$render/catalogue-values.yaml" --set "$enabled=true"
done
must_fail 'is a separate operator phase' -f "$render/cloud-values.yaml" -f "$render/catalogue-values.yaml" \
    --set ingress.enabled=true,api.middlewares.jwt.enabled=true \
    --set-string ingress.host=catalogue.example.invalid,ingress.gatewayName=fixture,ingress.gatewayNamespace=fixture
must_fail 'requires an allowed Svix HTTPS origin' -f "$render/cloud-values.yaml" -f "$render/catalogue-values.yaml" --set-string cloud.svixCatalogue.origin=https://example.invalid
must_fail 'requires local spec and key references and both SHA-256 pins' -f "$render/cloud-values.yaml" -f "$render/catalogue-values.yaml" --set-string cloud.svixCatalogue.specSHA256=
must_fail 'requires a separate existing ServiceAccount' -f "$render/cloud-values.yaml" -f "$render/catalogue-values.yaml" --set-string cloud.svixCatalogue.serviceAccountName=default
must_fail 'must use a dedicated key Secret' -f "$render/cloud-values.yaml" -f "$render/catalogue-values.yaml" --set-string cloud.svixCatalogue.keySecret=fixture-saas-runtime
printf '%s\n' 'PASS: portable, foundation, preparation, legacy, Cloud, split SaaS and refusal chart profiles'
