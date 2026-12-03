#!/bin/sh
# Probes the two operator-owned loopback port-forwards from README.md. No auth
# material, redirects, proxy, cluster configuration or database connections here.
set -eu
out=$(mktemp -d "${TMPDIR:-/tmp}/kaiten-npd-smoke.XXXXXX")
trap 'rm -r -- "$out"' EXIT
trap 'exit 1' HUP INT TERM
probe() {
    expected=$1 url=$2
    code=$(curl -q --silent --show-error --noproxy '*' --connect-timeout 2 --max-time 5 \
        --max-filesize 4194304 --output "$out/body" --write-out '%{http_code}' "$url")
    if [ "$code" != "$expected" ]; then
        printf 'Expected %s from %s, got %s\n' "$expected" "$url" "$code" >&2
        exit 1
    fi
    printf '%s %s\n' "$code" "$url"
}
probe 200 http://127.0.0.1:18080/api/healthz
probe 200 http://127.0.0.1:18080/api/readyz
probe 401 http://127.0.0.1:18080/api/users
probe 200 http://127.0.0.1:13181/
grep -qi '<title>.*Kaiten' "$out/body"
probe 200 http://127.0.0.1:13181/wasm/cel-engine.js
# Reject the SPA fallback returning HTML with HTTP 200 for a missing asset.
grep -q 'WebAssembly.instantiate' "$out/body"
probe 200 http://127.0.0.1:13181/wasm/cel-engine_bg.wasm
[ "$(od -An -tx1 -N4 "$out/body" | tr -d '[:space:]')" = 0061736d ]
printf '%s\n' 'PASS: API probes, anonymous tenant refusal, Console and CEL assets'
