#!/usr/bin/env bash
# Write the exact Community gqlgen fragment sequence to stdout. The caller
# supplies an exported source tree so configured patterns cannot see EE files.
set -euo pipefail
[[ $# == 1 ]] || { echo 'usage: assemble-graphql-schema.sh CE_SOURCE_ROOT' >&2; exit 2; }
root=$(cd "$1" && pwd -P)
cd -P "$root/api/internal/infrastructure/http/graphql"
if [[ $PWD != "$root/api/internal/infrastructure/http/graphql" || ! -f gqlgen.yml || -L gqlgen.yml ]]; then
  echo 'gqlgen.yml must be a regular file in the Community GraphQL source directory' >&2
  exit 1
fi
patterns=$(yq -e -r '.schema[]' gqlgen.yml)
[[ -n $patterns ]] || { echo 'gqlgen.yml has no schema fragments' >&2; exit 1; }
shopt -s nullglob
export LC_ALL=C
while IFS= read -r pattern; do
  [[ -n $pattern && $pattern != /* ]] || { echo 'the gqlgen fragment path must be relative' >&2; exit 1; }
  # Disable splitting, not globbing. Paths in the YAML are data, not shell code.
  IFS=''
  # shellcheck disable=SC2206
  matches=( $pattern )
  if (( ${#matches[@]} == 0 )); then
    printf 'gqlgen.yml pattern %s matches no Community fragment\n' "$pattern" >&2
    exit 1
  fi
  for file in "${matches[@]}"; do
    if [[ ! -e $file && ! -L $file ]]; then
      printf 'gqlgen.yml pattern %s matches no Community fragment\n' "$pattern" >&2
      exit 1
    fi
    parent=$(cd "$(dirname -- "$file")" && pwd -P)
    if [[ $parent != "$root/api/internal/"* || $file != *.graphqls || ! -f $file || -L $file ]]; then
      echo 'gqlgen.yml fragment is not a regular Community GraphQL source under api/internal' >&2
      exit 1
    fi
    cat -- "$file"
    printf '\n'
  done
done <<< "$patterns"
