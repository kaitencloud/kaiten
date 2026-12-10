#!/bin/sh
# Test the four packaged or source render stages and smoke checks without a cluster.
set -eu
here=$(CDPATH='' cd -- "$(dirname "$0")" && pwd -P)
chart=${1:-$here/../../../../charts/kaiten}
work=$(mktemp -d "${TMPDIR:-/tmp}/kaiten-npd-render.XXXXXX")
trap 'rm -r -- "$work"' EXIT
trap 'exit 1' HUP INT TERM
ref() { printf 'registry.invalid/preview/%s@sha256:%064d' "$1" "$2"; }
api=$(ref api 1)
console=$(ref console 2)
admin=$(ref admin 3)
for stage in prepare-core prepare-saas prepare-partitions serve; do
    sh "$here/render.sh" "$chart" "$stage" "$api" "$console" "$admin" > "$work/$stage.yaml"
    yq -o=json 'select(.kind != null)' "$work/$stage.yaml" > "$work/$stage.jsonl"
    jq -se 'length > 0 and all(.[]; .metadata.namespace == "kaiten-merge-smoke" and .metadata.labels["app.kubernetes.io/instance"] == "kaiten-merge-smoke")' "$work/$stage.jsonl" >/dev/null
done
job() {
    phase=$1 kind=$2 verb=$3 target=$4 db=$5 var=$6
    jq -se --arg kind "$kind" --arg verb "$verb" --arg target "$target" --arg db "$db" --arg var "$var" --arg admin "$admin" '
        length == 1 and .[0].kind == $kind and
        (.[0] | (.spec.jobTemplate.spec.template.spec // .spec.template.spec) |
          .automountServiceAccountToken == false and
          (.containers | length == 1) and
          (.containers[0] | .image == $admin and
            .args == ([$verb,$target] + (if $verb == "migrate" then ["up"] else [] end)) and
            .env == [{name:$var,valueFrom:{secretKeyRef:{name:$db,key:"dsn"}}}]))' "$work/$phase.jsonl" >/dev/null
}
job prepare-core Job migrate core kaiten-merge-core-owner KAITEN_DATABASE_CONNECTION_STRING
job prepare-saas Job migrate saas kaiten-merge-saas-owner SAAS_API_DATABASE_CONNECTION_STRING
job prepare-partitions CronJob usage-ledger ensure-partitions kaiten-merge-core-owner KAITEN_DATABASE_CONNECTION_STRING
jq -e '.spec.template.spec.serviceAccountName == "kaiten-merge-saas-migrate"' "$work/prepare-saas.jsonl" >/dev/null
jq -se --arg api "$api" --arg console "$console" '
    all(.[]; .kind == "ServiceAccount" or .kind == "ConfigMap" or .kind == "Deployment" or .kind == "Service") and
    ([.[] | select(.kind == "Service")] | length == 2 and all(.[]; (.spec.type // "ClusterIP") == "ClusterIP")) and
    ([.[] | select(.kind == "Deployment") | .spec.template] | length == 2 and
        all(.[]; .metadata.annotations["dapr.io/enabled"] == "false" and (.spec.containers | length == 1)) and
        ([.[].spec.containers[0].image] | sort) == ([$api,$console] | sort)) and
    ([.[] | select(.kind == "Deployment") | .spec.template.spec.containers[0] | select(.image == $api)] | length == 1 and
       (.[0] | (.envFrom // []) == [] and
         ([.env[] | select(.valueFrom.secretKeyRef) | .valueFrom.secretKeyRef.name] | sort) == ["kaiten-merge-core-reader", "kaiten-merge-saas-reader"] and
         ([.env[] | select(.name == "KAITEN_BILLING_ENABLED" or .name == "KAITEN_METERED_ENABLED")] | length == 2 and all(.[]; .value == "false")) and
         any(.env[]; .name == "KAITEN_EE_DEMO_STATUS_ENABLED" and .value == "true")))' "$work/serve.jsonl" >/dev/null
refuse() {
    if sh "$here/render.sh" "$chart" "$@" > "$work/refusal" 2>&1; then
        echo 'Unsafe or unexpected render succeeded' >&2
        exit 1
    fi
}
refuse unknown "$api" "$console" "$admin"
refuse serve registry.invalid/preview/api:latest "$console" "$admin"
refuse serve "$api" "$api" "$admin"
refuse serve "$api,api.enabled=false" "$console" "$admin"
refuse serve "$(printf '%s\n%s' "$api" 'extra=value')" "$console" "$admin"
# Both profiles use the exact same image set and chart, but different HTTP
# routes, issuers, listeners, namespace-local Secret refs and flag sources.
sites=$here/sites.example.json
for role in kbk fleet; do
    release="kaiten-merge-$role"
    host="$role.npd.example.invalid"
    for stage in prepare-core prepare-saas prepare-partitions serve; do
        sh "$here/render.sh" "$chart" "$stage" "$api" "$console" "$admin" "$role" "$sites" > "$work/role.yaml"
        yq -o=json 'select(.kind != null)' "$work/role.yaml" > "$work/role.jsonl"
        jq -se --arg release "$release" 'length > 0 and all(.[]; .metadata.namespace == $release)' "$work/role.jsonl" >/dev/null
        if [ "$stage" != serve ]; then
            jq -se --arg admin "$admin" 'length == 1 and (.[0] | .kind == "Job" or .kind == "CronJob") and
                (.[0] | (.spec.jobTemplate.spec.template.spec // .spec.template.spec) | .containers[0].image == $admin and (.volumes // []) == [])' "$work/role.jsonl" >/dev/null
        fi
    done
    jq -se --arg host "$host" --arg role "$role" --arg api "$api" --arg console "$console" '
        ([.[] | select(.kind == "HTTPRoute")] | length > 0 and
            all(.[]; .spec.hostnames == [$host] and .spec.parentRefs[0].name == ($role + "-rehearsal") and
                all(.spec.rules[].backendRefs[]; .port == 3000 or .port == 8080))) and
        ([.[] | select(.kind == "SecurityPolicy") | .spec.jwt.providers[]?.remoteJWKS.uri] | length > 0 and
            all(.[]; . == ("https://" + $role + "-auth.example.invalid/.well-known/jwks.json"))) and
        ([.[] | select(.kind == "ConfigMap" and .data.VITE_API_URL) | .data.VITE_API_URL] == ["https://" + $host + "/api"]) and
        all(.[]; .kind != "Job" and .kind != "CronJob" and .kind != "Secret" and .kind != "Component" and .kind != "EnvoyPatchPolicy") and
        ([.[] | select(.kind == "Deployment") | .spec.template] | length == 2 and
            all(.[]; .metadata.annotations["dapr.io/enabled"] == "false") and
            ([.[].spec.containers[0].image] | sort) == ([$api,$console] | sort)) and
        ([.[] | select(.kind == "Deployment") | .spec.template.spec as $p | $p.containers[] | select(.image == $api) |
          (.env | map({key:.name,value:.value}) | from_entries) as $env |
          $env.KAITEN_PLATFORM_FLAGS_ORGANIZATION_ID == "11111111-1111-4111-8111-111111111111" and
          $env.KAITEN_METERED_ENABLED == "false" and $env.KAITEN_BILLING_ENABLED == "false" and
          (if $role == "fleet" then
            $env.KAITEN_METERED_API_URL == "https://kbk.npd.example.invalid/api" and
            $env.KAITEN_METERED_TOKEN_FILE == "/var/run/kaiten-npd-kbk/token" and
            any($p.volumes[]; .secret.secretName == "kaiten-merge-kbk-flags" and .secret.items == [{key:"token",path:"token"}]) and
            any(.volumeMounts[]; .mountPath == "/var/run/kaiten-npd-kbk" and .readOnly == true)
          else
            $env.KAITEN_METERED_API_URL == null and $env.KAITEN_METERED_TOKEN_FILE == null and
            all($p.volumes[]; .secret.secretName != "kaiten-merge-kbk-flags")
          end)] == [true])' "$work/role.jsonl" >/dev/null
done
for bad in '.fleet.host = .kbk.host' '.fleet.jwksUrl = .kbk.jwksUrl' '.fleet.gatewayName = .kbk.gatewayName' \
    '.fleet.clerkPublishableKey = "pk_live_forbidden"' '.fleet.jwksUrl = "https://user@auth.invalid/.well-known/jwks.json"' \
    '.fleet.privileged = true' '.flagSourceOrgId = "00000000-0000-0000-0000-000000000000"'; do
    jq "$bad" "$sites" > "$work/bad-sites.json"
    refuse serve "$api" "$console" "$admin" fleet "$work/bad-sites.json"
done
cat "$sites" "$sites" > "$work/bad-sites.json"
refuse serve "$api" "$console" "$admin" fleet "$work/bad-sites.json"
mkdir "$work/bin"
cat > "$work/bin/curl" <<'FAKE'
#!/bin/sh
set -eu
while [ "$#" -gt 1 ]; do
    case "$1" in --output) shift; output=$1 ;; esac
    shift
done
case "$1" in
    http://127.0.0.1:18080/api/healthz|http://127.0.0.1:18080/api/readyz) printf '200' ;;
    http://127.0.0.1:18080/api/users) printf '%s' "${AUTH_STATUS:-401}" ;;
    http://127.0.0.1:13181/) echo '<title>Kaiten</title>' > "$output"; printf '200' ;;
    http://127.0.0.1:13181/wasm/cel-engine.js)
        printf '%s' "${ENGINE_BODY:-WebAssembly.instantiate}" > "$output"; printf '200' ;;
    http://127.0.0.1:13181/wasm/cel-engine_bg.wasm) printf '\000asm' > "$output"; printf '200' ;;
    *) exit 91 ;;
esac
FAKE
chmod 700 "$work/bin/curl"
PATH="$work/bin:$PATH" sh "$here/smoke.sh" >/dev/null
if AUTH_STATUS=200 PATH="$work/bin:$PATH" sh "$here/smoke.sh" >/dev/null 2>&1 ||
    ENGINE_BODY='<html>SPA fallback</html>' PATH="$work/bin:$PATH" sh "$here/smoke.sh" >/dev/null 2>&1; then
    echo 'Smoke test accepted an anonymous tenant request or missing CEL asset' >&2
    exit 1
fi
printf '%s\n' 'PASS: isolated NPD phases, distinct KbK/fleet values, restricted manifests and smoke refusals'
