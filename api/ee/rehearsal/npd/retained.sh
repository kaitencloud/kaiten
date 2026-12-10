#!/bin/sh
# Translate the declared NPD settings, not live Helm values or Kubernetes Secrets.
# No network, cluster writes, or registry operations.
set -eu

if [ "$#" -ne 8 ]; then
    echo "usage: $0 <gitops-root> <base-revision> <chart-repository@digest> <api@digest> <console@digest> <admin@digest> <split-chart-defaults.yaml> <new-output-dir>" >&2
    exit 2
fi
repo=$1
base=$(git -C "$repo" rev-parse --verify "$2^{commit}")
chart=$3
api=$4
console=$5
admin=$6
split_chart_defaults=$7
out=$8
export api console admin split_chart_defaults
for ref in "$chart" "$api" "$console" "$admin"; do
    printf '%s\n' "$ref" | grep -Eq '^[[:alnum:]][[:alnum:].:/_-]+@sha256:[0-9a-f]{64}$' || {
        echo 'all four inputs must be immutable repository@sha256 references' >&2
        exit 2
    }
done
[ "${api##*@}" != "${console##*@}" ] && [ "${api##*@}" != "${admin##*@}" ] && [ "${console##*@}" != "${admin##*@}" ] || {
    echo 'API, Console and admin-tools must be separate images' >&2
    exit 2
}
[ "${chart%@*}" = ghcr.io/kaitencloud/cloud/charts/kaiten ] &&
    [ "${api%@*}" = ghcr.io/kaitencloud/cloud/api ] &&
    [ "${console%@*}" = ghcr.io/kaitencloud/cloud/console ] &&
    [ "${admin%@*}" = ghcr.io/kaitencloud/cloud/admin-tools ] || {
    echo 'expected the distinct Cloud GHCR repositories, not Community packages' >&2
    exit 2
}
# Old chart defaults can contain installation inventory. Read them locally,
# never embed them in the application source or packaged chart.
yq -e '(.fleets | tag) == "!!seq"' "$split_chart_defaults" >/dev/null

# Refuse a different GitOps layout. Keep identities and credentials; stage
# the retained consumer at zero and configure the paired Core dead-letter path.
for ns in kaiten noprod; do
    export ns
    for release in kaiten saas-api; do
        export release
        git -C "$repo" show "$base:noprod/apps/$ns/$release.yaml" | yq -e '
            [.kind == "HelmRelease", .metadata.name == strenv(release),
             .metadata.namespace == strenv(ns), .spec.chartRef.name == strenv(release),
             .spec.chartRef.namespace == "flux-system", .spec.values.cloud == null,
             (.spec.valuesFrom | length) == 0, (.spec.postRenderers | length) == 0] | all
        ' >/dev/null
    done
    git -C "$repo" show "$base:noprod/apps/$ns/kaiten.yaml" | yq -e '
        .spec.values.dapr.enabled == true
    ' >/dev/null || {
        echo "$ns: the paired Core release must own the enabled Dapr Component" >&2
        exit 2
    }
    git -C "$repo" show "$base:noprod/apps/$ns/saas-api.yaml" | yq -e '
        [.spec.values.dapr.enabled == true,
         (.spec.values.dapr.appId // "saas-api") == "saas-api",
         .spec.values.bootstrap.enabled == (strenv(ns) == "kaiten"),
         .spec.values.replicaCount > 0] | all
    ' >/dev/null
done

# Include only the five changed input files, prefixed like the GitOps tree.
# Suspend both releases and stage the target receiver at zero replicas. An
# early resume must not let a new consumer take unresolved work.
mkdir "$out"
apps=$out/noprod/apps
mkdir -p "$apps/kaiten" "$apps/noprod"
git -C "$repo" show "$base:noprod/apps/sources.yaml" > "$apps/sources.yaml"
cat >> "$apps/sources.yaml" <<EOF
---
apiVersion: source.toolkit.fluxcd.io/v1
kind: OCIRepository
metadata:
  name: kaiten-ee-retained-npd
  namespace: flux-system
spec:
  interval: 10m
  url: oci://${chart%@*}
  provider: generic
  layerSelector:
    mediaType: application/vnd.cncf.helm.chart.content.v1.tar+gzip
    operation: copy
  ref:
    digest: ${chart##*@}
EOF
for ns in kaiten noprod; do
    for release in kaiten saas-api; do
        export release
        # $settings is a yq variable, not a shell substitution.
        # shellcheck disable=SC2016
        git -C "$repo" show "$base:noprod/apps/$ns/$release.yaml" | yq '
            .spec.suspend = true |
            .spec.chartRef.name = "kaiten-ee-retained-npd" |
            .spec.install.disableHooks = true |
            .spec.upgrade.disableHooks = true |
            .spec.rollback.disableHooks = true |
            .spec.upgrade.remediation.retries = 0 |
            .spec.upgrade.remediation.remediateLastFailure = false |
            if strenv(release) == "saas-api" then
                .spec.values |= (
                    if ((. | has("fleets")) == false and .bootstrap.enabled == true) then
                        .fleets = load(strenv(split_chart_defaults)).fleets
                    else . end
                ) |
                .spec.values as $settings |
                .spec.values = {"api":{"enabled":false},"app":{"enabled":false},
                  "cloud":{"retainedSaaS":{"enabled":true,"runHooks":false,"settings":$settings}}} |
                .spec.values.cloud.retainedSaaS.settings.replicaCount = 0 |
                .spec.upgrade.chartNameChangeStrategy = "InPlaceUpdate"
            else
                .spec.values.cloud.retainCDCDeadLetters = true |
                .spec.values.dapr.extraScopes |= ((. // []) + ["saas-api"] | unique)
            end |
            .spec.values.cloud.enabled = true |
            .spec.values.cloud.images = {"api":strenv(api),"console":strenv(console),"adminTools":strenv(admin)}
        ' > "$apps/$ns/$release.yaml"
    done
done
printf '%s\n' "$base" > "$out/gitops-base"
