#!/bin/sh
# Only Helm packaging/lint/template: never touches a kube context. Argument is
# the assembled chart directory or final chart archive, not the source chart.
set -eu
[ "$#" -ge 1 ] && [ "$#" -le 2 ] || { echo 'usage: test-chart-reference.sh ASSEMBLED_INFRA_CHART [PLATFORM_CHART]' >&2; exit 2; }
root=$(CDPATH='' cd -- "$(dirname -- "$0")/../.." && pwd)
chart=$1
platform=${2:-$root/charts/kaiten}
values="$root/charts/kaiten-infra/examples/reference-values.yaml"
render=$(mktemp -d "${TMPDIR:-/tmp}/kaiten-chart-reference.XXXXXX")
trap 'rm -rf "$render"' EXIT
trap 'exit 1' HUP INT TERM

infra() {
    helm template kaiten-infra "$chart" --namespace kaiten -f "$values" "$@"
}
# helm lint does not offer --is-upgrade. Lint the install; template later
# phases in upgrade mode, just like the documented install sequence.
helm lint "$chart" -f "$values" > /dev/null
infra > "$render/control-planes.yaml"
for phase in rabbitmq-controllers broker foundation; do
    infra --is-upgrade --set reference.phase="$phase" > "$render/$phase.yaml"
done
infra --is-upgrade --set reference.phase=foundation --set debeziumServer.enabled=true \
    --set reference.schemaCheck.image=example.invalid/kaiten/admin:fixture > "$render/cdc.yaml"
infra --is-upgrade --set reference.phase=foundation --set debeziumServer.enabled=true \
    --set reference.schemaCheck.image=example.invalid/kaiten/admin:fixture \
    --set reference.postgres.enabled=false --set rabbitmq.enabled=false --set reference.externalRabbitmqHost=broker.external \
    --set reference.controllers.certManager=false --set reference.controllers.dapr=false \
    --set reference.controllers.rabbitmqCluster=false --set reference.controllers.rabbitmqTopology=false \
    --set reference.controllers.debezium=false > "$render/reuse.yaml"
helm template kaiten "$platform" --namespace kaiten -f "$root/charts/kaiten/examples/reference-values.yaml" > "$render/platform.yaml"

must_fail() {
    message=$1
    shift
    if infra "$@" > "$render/refusal" 2>&1; then
        echo "helm unexpectedly accepted: $*" >&2
        exit 1
    fi
    grep -Fq "$message" "$render/refusal" || { cat "$render/refusal" >&2; exit 1; }
}
must_fail 'start a new reference release at control-planes' --set reference.phase=foundation
must_fail 'activate reference CDC only on an upgrade' --set reference.phase=foundation --set debeziumServer.enabled=true
must_fail 'activate reference CDC only on an upgrade' --is-upgrade --set reference.phase=broker --set debeziumServer.enabled=true
must_fail 'requires a matched schemaCheck.image' --is-upgrade --set reference.phase=foundation --set debeziumServer.enabled=true
must_fail 'requires persistent offset storage' --is-upgrade --set reference.phase=foundation --set debeziumServer.enabled=true \
    --set reference.schemaCheck.image=example.invalid/kaiten/admin:fixture --set debeziumServer.storage.type=ephemeral
must_fail 'schemaInclude=public' --is-upgrade --set reference.phase=foundation --set debeziumServer.enabled=true \
    --set reference.schemaCheck.image=example.invalid/kaiten/admin:fixture --set-string debeziumServer.replication.schemaInclude=private
must_fail 'skippedOperations=u,d,t' --is-upgrade --set reference.phase=foundation --set debeziumServer.enabled=true \
    --set reference.schemaCheck.image=example.invalid/kaiten/admin:fixture --set-string debeziumServer.replication.skippedOperations=c
must_fail 'needs distinct publisher and subscriber Secrets' --set reference.rabbitmqPublisherSecret=kaiten-rabbitmq-subscriber
must_fail 'never runs the legacy infra schema migration hook' --set migrate.enabled=true --set migrate.database.existingSecret=unwanted-ddl
must_fail 'separate named Secrets' --set reference.postgres.adminSecret=kaiten-migration-db
if helm template kaiten-infra "$root/charts/kaiten-infra" -f "$values" > "$render/unassembled" 2>&1; then
    echo 'reference render unexpectedly accepted unassembled source chart' >&2; exit 1
fi
grep -Fq 'use the assembled kaiten-infra archive' "$render/unassembled"
ruby "$root/scripts/tests/chart-reference.rb" "$render"

# Exercise the same transition validator under the real Helm template engine,
# with installed state supplied by the fixture instead of lookup/a kubeconfig.
fixture="$render/transitions"
mkdir -p "$fixture/templates"
cp "$root/charts/kaiten-infra/Chart.yaml" "$root/charts/kaiten-infra/values.yaml" "$fixture/"
cp "$root/charts/kaiten-infra/templates/reference/_state.tpl" "$fixture/templates/"
cat > "$fixture/templates/probe.yaml" <<'HELM'
{{- include "kaiten-infra.validateReferenceTransition" (dict "previous" .Values.previous "next" .Values.next) }}
HELM
transition() {
    wanted=$1
    shift
    if helm template kaiten-infra "$fixture" "$@" > "$render/transition-result" 2>&1; then
        [ "$wanted" = pass ] || { echo "unexpected successful transition: $*" >&2; exit 1; }
    else
        if [ "$wanted" = pass ] || ! grep -Fq "$wanted" "$render/transition-result"; then
            cat "$render/transition-result" >&2
            exit 1
        fi
    fi
}
base='previous.layout=frozen,next.layout=frozen,previous.cdcIdentity=,next.cdcIdentity='
transition pass --set-string "$base,previous.phase=control-planes,next.phase=rabbitmq-controllers"
transition pass --set-string "$base,previous.phase=broker,next.phase=broker"
transition pass --set-string "$base,previous.phase=foundation,next.phase=foundation,next.cdcIdentity=binding"
transition 'state is missing' --set-string next.phase=foundation
transition 'ownership are fixed at install' --set-string "$base,previous.phase=foundation,next.phase=foundation,next.layout=new"
transition 'cannot move from control-planes to broker' --set-string "$base,previous.phase=control-planes,next.phase=broker"
transition 'cannot move from foundation to broker' --set-string "$base,previous.phase=foundation,next.phase=broker"
transition 'requires a separately applied foundation phase' --set-string "$base,previous.phase=broker,next.phase=foundation,next.cdcIdentity=binding"
transition 'cannot be disabled or change' --set-string "$base,previous.phase=foundation,next.phase=foundation,previous.cdcIdentity=binding"
transition 'cannot be disabled or change' --set-string "$base,previous.phase=foundation,next.phase=foundation,previous.cdcIdentity=old,next.cdcIdentity=new"
printf '%s\n' 'PASS: reference upgrades refuse phase skips, regressions, owner replacement, and CDC identity changes'
