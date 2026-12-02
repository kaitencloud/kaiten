#!/bin/sh
# Build both edition-shaped entrypoints over the real Core packages, without
# importing EE code or starting any database, API, or provider client.
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
scratch=$(mktemp -d "${TMPDIR:-/tmp}/kaiten-edition-composition.XXXXXX")
trap 'rm -rf "$scratch"' EXIT
trap 'exit 1' HUP INT TERM
export GOWORK=off GOTOOLCHAIN=local GOPROXY=off GOSUMDB=off

api="$scratch/api"
mkdir -p "$api/ee/cmd/server" "$api/ee/cmd/admin-tools"
cp "$root/api/go.mod" "$root/api/go.sum" "$api/"
for dir in config internal pkg; do
    ln -s "$root/api/$dir" "$api/$dir"
done
cp "$api/go.mod" "$api/go.sum" "$api/ee/"
cd "$api/ee"
go mod edit -module=github.com/kaitencloud/kaiten/api/ee \
    -require=github.com/kaitencloud/kaiten/api@v0.0.0 \
    -replace=github.com/kaitencloud/kaiten/api=..

cat > cmd/server/main.go <<'GO'
package main

import (
    "github.com/kaitencloud/kaiten/api/internal/infrastructure/http/server"
    "github.com/kaitencloud/kaiten/api/internal/serve"
)

func main() { serve.Main(server.New) }
GO
cat > cmd/admin-tools/main.go <<'GO'
package main

import (
    "fmt"
    "os"

    "github.com/spf13/cobra"

    "github.com/kaitencloud/kaiten/api/internal/admin"
)

func main() {
    root := admin.NewCommand()
    migrate, _, err := root.Find([]string{"migrate"})
    if err != nil || migrate.Name() != "migrate" {
        fmt.Fprintln(os.Stderr, "Core migrate group is unavailable")
        os.Exit(1)
    }
    migrate.AddCommand(&cobra.Command{
        Use: "fixture",
        Args: cobra.NoArgs,
        RunE: func(cmd *cobra.Command, _ []string) error {
            if os.Getenv("FIXTURE_ARCHIVE_DSN") == "" {
                return fmt.Errorf("FIXTURE_ARCHIVE_DSN is required")
            }
            fmt.Fprintln(cmd.OutOrStdout(), "edition command on Core admin")
            return nil
        },
    })
    if err := admin.Execute(root); err != nil {
        fmt.Fprintln(os.Stderr, err)
        os.Exit(1)
    }
}
GO

list() { go list -mod=readonly -deps "$1"; }
list ./cmd/server > "$scratch/api-deps"
list ./cmd/admin-tools > "$scratch/admin-deps"
grep -Fxq github.com/kaitencloud/kaiten/api/internal/serve "$scratch/api-deps"
grep -Fxq github.com/kaitencloud/kaiten/api/internal/admin "$scratch/admin-deps"
if grep -Eq '(^github.com/kaitencloud/kaiten/api/internal/admin($|/)|^github.com/pressly/goose/)' "$scratch/api-deps"; then
    echo 'edition API depends on admin or Goose' >&2
    exit 1
fi
if grep -Fxq github.com/kaitencloud/kaiten/api/internal/serve "$scratch/admin-deps"; then
    echo 'edition admin depends on HTTP startup' >&2
    exit 1
fi

# Compare selected versions for the dependencies actually linked by each role,
# excluding the main and local Core modules in the synthetic edition.
external_modules() {
    go list -mod=readonly -deps -f '{{with .Module}}{{if .Version}}{{.Path}} {{.Version}}{{with .Replace}} => {{.Path}} {{.Version}}{{end}}{{end}}{{end}}' \
        "$1" > "$scratch/linked-modules"
    sed -e '/^$/d' -e '/^github\.com\/kaitencloud\/kaiten\/api v0\.0\.0 => \.\./d' \
        "$scratch/linked-modules" | LC_ALL=C sort -u
}
for role in server admin-tools; do
    (cd "$root/api" && external_modules "./cmd/$role") > "$scratch/core-$role"
    external_modules "./cmd/$role" > "$scratch/edition-$role"
    diff -u "$scratch/core-$role" "$scratch/edition-$role"
done

go build -mod=readonly -o "$scratch/kaiten-api" ./cmd/server
go build -mod=readonly -o "$scratch/kaiten-admin-tools" ./cmd/admin-tools
actual=$(KAITEN_DATABASE_CONNECTION_STRING='' FIXTURE_ARCHIVE_DSN=synthetic \
    "$scratch/kaiten-admin-tools" migrate fixture)
[ "$actual" = 'edition command on Core admin' ]
expect_failure() {
    diagnostic=$1
    shift
    if "$@" > "$scratch/output" 2> "$scratch/error"; then
        echo "unexpected success: expected $diagnostic" >&2
        exit 1
    fi
    test ! -s "$scratch/output"
    grep -Fq "$diagnostic" "$scratch/error"
}
expect_failure 'FIXTURE_ARCHIVE_DSN is required' env FIXTURE_ARCHIVE_DSN='' \
    KAITEN_DATABASE_CONNECTION_STRING=synthetic "$scratch/kaiten-admin-tools" migrate fixture
for target in '' core; do
    # Both spellings independently require the Core DSN. An edition credential
    # cannot satisfy either, and none of these branches attempts a connection.
    if [ -z "$target" ]; then
        set -- migrate version
    else
        set -- migrate core version
    fi
    expect_failure 'KAITEN_DATABASE_CONNECTION_STRING is required' env \
        KAITEN_DATABASE_CONNECTION_STRING='' FIXTURE_ARCHIVE_DSN=synthetic "$scratch/kaiten-admin-tools" "$@"
done
printf '%s\n' 'PASS: nested-module role builds, linked dependency parity and separate migration credential resolution (synthetic)'
