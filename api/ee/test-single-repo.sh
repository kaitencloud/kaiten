#!/usr/bin/env bash
# Offline backend packaging proof for the current local candidate. No engine,
# provider, network dependency resolution, schema execution or release upload.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
scratch=$(mktemp -d "${TMPDIR:-/tmp}/kaiten-ee-single-repo.XXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
trap 'exit 1' HUP INT TERM

# Snapshot the API build context, including unpublished candidate changes but
# excluding Git-ignored files. Do not carry repo links or a sibling checkout.
if [[ -n $(find api -type l -print -quit) ]]; then
    echo 'API snapshot must not contain symbolic links' >&2
    exit 1
fi
git ls-files -z --cached --others --exclude-standard -- api | while IFS= read -r -d '' path; do
    [[ -e $path ]] || continue # tracked files deliberately moved/deleted
    if [[ ! -f $path ]]; then
        echo 'API snapshot must contain only regular files' >&2
        exit 1
    fi
    printf '%s\0' "$path"
done > "$scratch/inputs"
mkdir "$scratch/checkout" "$scratch/home" "$scratch/bin"
COPYFILE_DISABLE=1 tar --null --no-recursion -T "$scratch/inputs" -cf "$scratch/source.tar"
tar -xf "$scratch/source.tar" -C "$scratch/checkout"

# Keep the existing offline Go caches, not the user's environment/profile.
GOTOOLCHAIN=local go env GOMODCACHE GOCACHE > "$scratch/go-cache"
{ IFS= read -r modcache; IFS= read -r buildcache; } < "$scratch/go-cache"
cd "$scratch/checkout"
env -i PATH="$PATH" HOME="$scratch/home" TMPDIR="$scratch" GOENV=off \
    GOMODCACHE="$modcache" GOCACHE="$buildcache" GOTOOLCHAIN=local GOWORK=off \
    GOPROXY=off GOSUMDB=off GOVCS='*:off' bash -euo pipefail -s -- "$scratch/bin" <<'CHECK'
sh api/ee/test-local.sh
cd api/ee
for role in server admin-tools; do
    case "$role" in
        server) binary="$1/kaiten-api" ;;
        admin-tools) binary="$1/kaiten-admin-tools" ;;
    esac
    CGO_ENABLED=0 GOOS=linux GOARCH=amd64 GOAMD64=v1 go build -mod=readonly \
        -buildvcs=false -trimpath -ldflags='-s -w' -o "$binary" "./cmd/$role"
    go version -m "$binary" > "$binary.info"
    awk -v expected="github.com/kaitencloud/kaiten/api/ee/cmd/$role" \
        '$1 == "path" && $2 == expected { found=1 } END { exit !found }' "$binary.info"
    file -b "$binary" | grep -Eq 'ELF 64-bit.*x86-64.*statically linked'
done
printf '%s\n' 'PASS: one standalone Kaiten source tree builds the static Cloud API and separate operator tools'
CHECK
