#!/usr/bin/env bash
# Test the actual release assembler, without registry credentials or publication.
set -euo pipefail
[[ $# == 1 ]] || { echo 'usage: test-ce-contracts.sh CE_SOURCE_ROOT' >&2; exit 2; }
root=$(cd "$1" && pwd -P)
assembler=$(cd "$(dirname "$0")/../.." && pwd)/scripts/contract/assemble-graphql-schema.sh
work=$(mktemp -d "${TMPDIR:-/tmp}/kaiten-ce-contracts.XXXXXX")
trap 'rm -rf "$work"' EXIT
trap 'exit 1' HUP INT TERM

bash "$assembler" "$root" > "$work/actual.graphqls"
# Compare with the old workflow's concatenation. Preserve fragment and glob
# ordering, byte for byte, so this boundary does not change a published schema.
(
  cd "$root/api/internal/infrastructure/http/graphql"
  shopt -s nullglob
  export LC_ALL=C
  while IFS= read -r pattern; do
    # shellcheck disable=SC2206 # legacy glob semantics, on the real fixture only
    files=( $pattern )
    for file in "${files[@]}"; do cat "$file"; printf '\n'; done
  done < <(yq -e -r '.schema[]' gqlgen.yml)
) > "$work/previous.graphqls"
[[ -s "$work/previous.graphqls" ]]
cmp "$work/previous.graphqls" "$work/actual.graphqls"

fixture="$work/edition"
schema_dir="$fixture/api/internal/infrastructure/http/graphql"
mkdir -p "$schema_dir" "$work/excluded-ee"
printf 'type Query { community: String }\n' > "$schema_dir/schema.graphqls"
printf 'extend type Query { syntheticExcluded: String }\n' > "$work/excluded-ee/extra.graphqls"
printf 'schema: [schema.graphqls]\n' > "$schema_dir/gqlgen.yml"
bash "$assembler" "$fixture" > "$work/fixture.graphqls"
grep -q community "$work/fixture.graphqls"
refuse() {
  local reason=$1 path=$2
  printf 'schema: [schema.graphqls, "%s"]\n' "$path" > "$schema_dir/gqlgen.yml"
  if bash "$assembler" "$fixture" > "$work/rejected.graphqls" 2> "$work/refusal"; then
    echo 'CE assembler accepted a non-Community fragment' >&2
    exit 1
  fi
  grep -Fq "$reason" "$work/refusal"
  ! grep -q syntheticExcluded "$work/rejected.graphqls"
}
refuse 'matches no Community fragment' '../../../../ee/extra.graphqls'
ln -s "$work/excluded-ee/extra.graphqls" "$schema_dir/linked.graphqls"
refuse 'not a regular Community GraphQL source' linked.graphqls
ln -s "$work/excluded-ee" "$fixture/api/internal/linked-out"
refuse 'not a regular Community GraphQL source' '../../../linked-out/extra.graphqls'
refuse 'must be relative' "$work/excluded-ee/extra.graphqls"
printf 'schema: []\n' > "$schema_dir/gqlgen.yml"
if bash "$assembler" "$fixture" > "$work/rejected.graphqls" 2> "$work/refusal"; then
  echo 'CE assembler accepted an empty schema' >&2
  exit 1
fi
printf '%s\n' 'PASS: byte-identical CE GraphQL and rejection of missing, escaping and symlinked fragments'
