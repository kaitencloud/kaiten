#!/bin/sh
# Run from the staged CE root. The docs commands build handlers with no database
# or listener. Never validate a public artifact using the Cloud entrypoint.
set -eu
cd "$(dirname "$0")/../.."
root=$PWD
work=$(mktemp -d "${TMPDIR:-/tmp}/kaiten-ce-openapi.XXXXXX")
trap 'rm -rf "$work"' EXIT
trap 'exit 1' HUP INT TERM
export GOWORK=off
cd api
go build -mod=readonly -o "$work/docs" ./cmd/docs
for document in openapi platform-openapi; do
    "$work/docs" "$document" > "$work/$document.yaml"
    if ! cmp -s "$work/$document.yaml" "$root/app/$document.yaml"; then
        echo "app/$document.yaml differs from the Community handlers; regenerate it with task generate:oas" >&2
        exit 1
    fi
done
printf '%s\n' 'PASS: Core and Platform OpenAPI match the Community handlers'
