#!/bin/sh
set -eu
exporter=$(cd "$(dirname "$0")/../.." && pwd)/scripts/export-ce-source.sh
scratch=$(mktemp -d "${TMPDIR:-/tmp}/kaiten-ce-test.XXXXXX")
trap 'rm -rf "$scratch"' EXIT
trap 'exit 1' HUP INT TERM

# The mixed fixture is a Git tree, not a working-directory filter test.
# Use small stand-ins for the required build and distribution inputs.
mkdir "$scratch/repo" "$scratch/export"
cd "$scratch/repo"
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME='Source export test' GIT_AUTHOR_EMAIL=ce-source-test@example.invalid
export GIT_COMMITTER_NAME="$GIT_AUTHOR_NAME" GIT_COMMITTER_EMAIL="$GIT_AUTHOR_EMAIL"
git init -q --template=''
for path in LICENSE NOTICE THIRD_PARTY_NOTICES.md TRADEMARKS.md README.md \
    DEVELOPMENT.md DESIGN.md CONTRIBUTING.md DCO.md SECURITY.md CODE_OF_CONDUCT.md \
    AGENTS.md CLAUDE.md .agents/marker .claude/marker .codex/marker .github/marker \
    .dockerignore .editorconfig .env.example .gitignore .gitleaks.toml .pre-commit-config.yaml \
    Taskfile.yml compose.yml compose.debug.yml docker/marker scripts/marker \
    package.json pnpm-lock.yaml pnpm-workspace.yaml vite.config.ts commitlint.config.cjs .npmrc \
    api/go.mod api/Containerfile api/Containerfile.admin-tools app/Dockerfile \
    app/package.json app/openapi.yaml app/ee-looking-name \
    packages/api-codegen/package.json packages/theme/package.json \
    charts/kaiten/Chart.yaml charts/kaiten-infra/Chart.yaml; do
    mkdir -p "$(dirname "$path")"
    printf 'community source\n' > "$path"
done
mkdir -p api/ee/cmd app/ee/assets app/.kaiten-cloud/dist packages/ee charts/ee private docker/config \
    charts/kaiten/files/retained-saas charts/kaiten/templates/retained-saas
printf 'must not ship\n' > charts/kaiten/files/retained-saas/values.yaml
printf 'must not ship\n' > charts/kaiten/templates/retained-saas/deployment.yaml
printf 'must not ship\n' | tee api/ee/go.mod api/ee/cmd/main.go app/ee/assets/marker app/.kaiten-cloud/dist/marker packages/ee/marker charts/ee/marker private/marker docker/config/local-saas-db.sql >/dev/null
git add -f -- .
# The object exists only in the disposable fixture; no branch is changed.
revision=$(git commit-tree "$(git write-tree)" -m 'Mixed source fixture')
sh "$exporter" "$revision" > "$scratch/export.tar"
[ "$(git get-tar-commit-id < "$scratch/export.tar")" = "$revision" ]

printf 'a local edit that must not ship\n' >> api/go.mod
printf 'untracked output\n' > app/ce-local-output
printf 'staged but not committed\n' > app/ce-staged-output
git add -f app/ce-staged-output
sh "$exporter" "$revision" > "$scratch/repeat.tar"
cmp "$scratch/export.tar" "$scratch/repeat.tar"
if sh "$exporter" --worktree-attributes > "$scratch/bad.tar" 2> "$scratch/error"; then
    echo 'non-revision argument unexpectedly accepted' >&2
    exit 1
fi
[ ! -s "$scratch/bad.tar" ]

tar -xf "$scratch/export.tar" -C "$scratch/export"
cd "$scratch/export"
for path in LICENSE NOTICE THIRD_PARTY_NOTICES.md api/go.mod api/Containerfile \
    api/Containerfile.admin-tools app/Dockerfile app/package.json app/openapi.yaml \
    pnpm-lock.yaml packages/theme/package.json packages/api-codegen/package.json \
    charts/kaiten/Chart.yaml charts/kaiten-infra/Chart.yaml Taskfile.yml .npmrc app/ee-looking-name; do
    test -s "$path"
done
for path in .git api/ee app/ee app/.kaiten-cloud packages/ee charts/ee private docker/config/local-saas-db.sql \
    app/ce-local-output app/ce-staged-output charts/kaiten/files/retained-saas charts/kaiten/templates/retained-saas; do
    test ! -e "$path" && test ! -L "$path" || { echo "unexpected export path: $path" >&2; exit 1; }
done
printf '%s\n' 'PASS: CE export is pinned, excludes committed EE and ignores local/staged files'
