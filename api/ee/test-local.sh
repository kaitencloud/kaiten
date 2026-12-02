#!/bin/sh
# Unpublished Cloud candidate: validate the actual package graphs and both
# native roles, without connecting to any database or provider.
set -eu
cd -P "$(dirname "$0")"
export GOTOOLCHAIN=local GOWORK=off GOPROXY=off GOSUMDB=off
parent=github.com/kaitencloud/kaiten/api
parent_dir=$(cd .. && pwd -P)
if [ "$(go list -mod=readonly -m -f '{{with .Replace}}{{.Dir}}{{end}}' "$parent")" != "$parent_dir" ]; then
    echo 'Cloud must resolve Core from the same source tree' >&2
    exit 1
fi
scratch=$(mktemp -d "${TMPDIR:-/tmp}/kaiten-ee-local.XXXXXX")
trap 'rm -rf "$scratch"' EXIT
trap 'exit 1' HUP INT TERM

require_pkg() { grep -Fxq "$1" "$2"; }
selected_modules() {
    go list -mod=readonly -deps -f '{{with .Module}}{{if .Version}}{{.Path}} {{.Version}}{{with .Replace}} => {{if .Version}}{{.Path}} {{.Version}}{{else}}local {{.Dir}}{{end}}{{end}}{{end}}{{end}}' "$1" > "$scratch/modules"
    # The only linked local module may be Core from this source tree. An
    # absolute replacement into a sibling checkout could mask a bad package.
    if ! awk -v core="$parent v0.0.0 => local $parent_dir" '
        NF && $0 != core {
            if (($3 == "=>" && $4 == "local") || $1 ~ /^github[.]com\/kaitencloud\/saas-api(\/|$)/) {
                forbidden=1
            } else {
                print
            }
        }
        END { exit forbidden }
    ' "$scratch/modules" > "$scratch/selected"; then
        echo 'role links a legacy SaaS or unexpected local module' >&2
        exit 1
    fi
    LC_ALL=C sort -u "$scratch/selected"
}

for role in server admin-tools; do
    go list -mod=readonly -deps "./cmd/$role" > "$scratch/$role"
    require_pkg "$parent/ee/cmd/$role" "$scratch/$role"
    (cd .. && selected_modules "./cmd/$role") > "$scratch/core-$role-versions"
    selected_modules "./cmd/$role" > "$scratch/cloud-$role-versions"
    # EE may add dependencies; shared versions and replacements must match.
    awk 'NR==FNR { core[$1]=$0; next } $1 in core && $0 != core[$1] {print core[$1] " -> " $0; exit 1}' \
        "$scratch/core-$role-versions" "$scratch/cloud-$role-versions"
done
require_pkg "$parent/internal/serve" "$scratch/server"
require_pkg "$parent/internal/admin" "$scratch/admin-tools"
if grep -Eq '(/internal/admin($|/)|/internal/commands/|^github.com/pressly/goose/)' "$scratch/server"; then
    echo 'Cloud API links admin or migration driver packages' >&2
    exit 1
fi
if grep -Eq '(/internal/serve$|/internal/infrastructure/http/server$)' "$scratch/admin-tools"; then
    echo 'Cloud admin links a serving process' >&2
    exit 1
fi

# A feature may import typed Core operations or callers, not Core storage or
# its ambient transaction. Inspect direct feature imports, not transitive ones
# through the Core application.
go list -mod=readonly -f '{{range .Imports}}{{println .}}{{end}}' ./internal/cloudops/... ./internal/outboundwebhooks/... > "$scratch/feature-imports"
if grep -Eq '^github\.com/kaitencloud/kaiten/api/internal/(infrastructure/(database|uow)(/|$)|modules/.*/infrastructure/)' "$scratch/feature-imports"; then
    echo 'EE feature imports Core storage or unit of work directly' >&2
    exit 1
fi

# Check Core's serving tests in the nested module's selected graph as well.
go test -mod=readonly -shuffle=on "$parent/internal/infrastructure/http/server"
go test -mod=readonly -shuffle=on ./...
go build -mod=readonly -o "$scratch/kaiten-api" ./cmd/server
go build -mod=readonly -o "$scratch/kaiten-admin-tools" ./cmd/admin-tools
# Help registers both migration families without a database.
"$scratch/kaiten-admin-tools" migrate --help > "$scratch/help"
grep -Eq '^  core[[:space:]]' "$scratch/help"
grep -Eq '^  saas[[:space:]]' "$scratch/help"
printf '%s\n' 'PASS: local Cloud API/admin builds, role boundaries and shared dependencies'
