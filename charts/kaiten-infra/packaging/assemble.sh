#!/bin/sh
# Build-time only. Output is a complete chart; Helm install fetches no chart dependencies.
set -eu
[ "$#" -ge 1 ] && [ "$#" -le 2 ] || { echo 'usage: assemble.sh OUTPUT_CHART_DIR [LOCAL_UPSTREAM_ARTIFACTS]' >&2; exit 2; }
packaging=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
output=$1
local_sources=${2:-}
[ ! -e "$output" ] || { echo "refusing to overwrite $output" >&2; exit 2; }
work=$(mktemp -d "${TMPDIR:-/tmp}/kaiten-infra-assembly.XXXXXX")
trap 'rm -rf "$work"' EXIT
trap 'exit 1' HUP INT TERM
while read -r name digest url; do
    case "$name" in ''|'#'*) continue ;; esac
    if [ -n "$local_sources" ]; then
        cp "$local_sources/$name" "$work/$name"
    else
        curl --proto '=https' --proto-redir '=https' -fsSL --retry 2 --max-time 90 "$url" -o "$work/$name"
    fi
    printf '%s  %s\n' "$digest" "$work/$name" | shasum -a 256 -c - >/dev/null
done < "$packaging/sources.lock"

staged="$work/kaiten-infra"
cp -R "$packaging/.." "$staged"
mkdir -p "$staged/upstream/attributions"
# Render the upstream charts with fixed discovery inputs. Debezium uses its
# upstream explicit namespaces mode; the sentinel is bound to the application
# namespace at render time. Installation never runs these commands.
helm template dapr "$work/dapr-1.18.3.tgz" --namespace dapr-system \
    --kube-version 1.34.0 --include-crds > "$work/dapr.yaml"
helm template debezium-operator "$work/debezium-operator-3.6.0.tgz" --namespace debezium-system \
    --kube-version 1.34.0 --include-crds \
    --set-string app.envs.QUARKUS_OPERATOR_SDK_CONTROLLERS_DEBEZIUMSERVER_NAMESPACES=kaiten-reference-app-placeholder > "$work/debezium.yaml"
ruby "$packaging/bundle.rb" "$work" "$staged/upstream"
cp "$work/"*-LICENSE* "$work/"*-NOTICE "$staged/upstream/attributions/"
cp "$packaging/sources.lock" "$staged/upstream/attributions/"
mv "$staged" "$output"
