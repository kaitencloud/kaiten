#!/bin/sh
# Offline renderer only. It never calls Helm install/upgrade, kubectl or a registry.
set -eu
if [ "$#" -ne 5 ] && [ "$#" -ne 7 ]; then
    echo 'usage: sh render.sh CHART prepare-core|prepare-saas|prepare-partitions|serve API_IMAGE CONSOLE_IMAGE ADMIN_IMAGE [kbk|fleet SITES_JSON]' >&2
    exit 2
fi
here=$(CDPATH='' cd -- "$(dirname "$0")" && pwd -P)
chart=$1 phase=$2 api=$3 console=$4 admin=$5
release=kaiten-merge-smoke
role=
if [ "$#" -eq 7 ]; then
    role=$6 sites=$7
    case "$role" in kbk|fleet) release="kaiten-merge-$role" ;; *) echo 'Unknown NPD role' >&2; exit 2 ;; esac
    test -f "$sites" && test ! -L "$sites" || { echo 'Supply a regular site JSON file' >&2; exit 2; }
    case "$sites" in /*) ;; *) sites="./$sites" ;; esac
fi
for image in "$api" "$console" "$admin"; do
    # An explicit registry and immutable, distinct digests. Do not accept Helm
    # --set metacharacters, tags, credentials, or short/unqualified image names.
    case "$image" in
        *[!a-z0-9./:@_-]*) echo 'Invalid image reference characters' >&2; exit 2 ;;
    esac
    if ! printf '%s\n' "$image" | LC_ALL=C grep -Eq '^[a-z0-9][a-z0-9.-]*[.][a-z0-9.-]+(:[0-9]{1,5})?(/[a-z0-9][a-z0-9._-]*)+@sha256:[0-9a-f]{64}$'; then
        echo 'Expected three registry-qualified, digest-only image references' >&2
        exit 2
    fi
done
case "$phase" in
    prepare-core) set -- --set migrate.enabled=true ;;
    prepare-saas) set -- --set cloud.migrate.enabled=true ;;
    prepare-partitions) set -- --set usageLedgerPartitions.enabled=true ;;
    serve) set -- --set api.enabled=true,app.enabled=true,cloud.demoStatusEnabled=true ;;
    *) echo 'Unknown NPD rehearsal stage' >&2; exit 2 ;;
esac
if ! [ -d "$chart" ] && ! [ -f "$chart" ]; then
    echo 'Supply a local chart directory or packaged chart' >&2
    exit 2
fi
# A relative path beginning with '-' must not be parsed as a Helm option.
case "$chart" in /*) ;; *) chart="./$chart" ;; esac
set -- --values "$here/values.yaml" --set-string "cloud.images.api=$api,cloud.images.console=$console,cloud.images.adminTools=$admin" "$@"
if [ -n "$role" ]; then
    umask 077
    work=$(mktemp -d)
    trap 'rm -r -- "$work"' EXIT
    trap 'exit 1' HUP INT TERM
    # Exactly one site object; no Helm override or credentials from arbitrary input.
    if ! jq -e -s --arg role "$role" -f "$here/role-values.jq" "$sites" > "$work/role.json" 2>/dev/null; then
        echo 'Invalid NPD site pair: check role values and distinct test hosts, listeners and issuers' >&2
        exit 2
    fi
    if [ "$phase" = serve ]; then
        set -- "$@" --values "$work/role.json"
    fi
fi
helm template "$release" "$chart" --namespace "$release" "$@"
