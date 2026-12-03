#!/bin/sh
# Write a Community Edition source tar to stdout from one committed revision.
set -eu
if [ "$#" -gt 1 ]; then
    echo 'Usage: export-ce-source.sh [revision]' >&2
    exit 2
fi
root=$(git rev-parse --show-toplevel)
revision=$(git -C "$root" rev-parse --verify --end-of-options "${1:-HEAD}^{commit}")
set --
if git -C "$root" cat-file -e "$revision:.npmrc" 2>/dev/null; then
    set -- .npmrc
fi

# Select what the standalone build and developer workflow need. Exclude the
# two EE roots and Cloud build output even if Git tracks them. Review any
# new distribution inputs here; a directory outside this list is not exported.
exec git -C "$root" archive --format=tar "$revision" -- \
    LICENSE NOTICE THIRD_PARTY_NOTICES.md TRADEMARKS.md \
    README.md DEVELOPMENT.md DESIGN.md CONTRIBUTING.md DCO.md SECURITY.md CODE_OF_CONDUCT.md \
    AGENTS.md CLAUDE.md .agents .claude .codex .github \
    .dockerignore .editorconfig .env.example .gitignore .gitleaks.toml .pre-commit-config.yaml \
    Taskfile.yml compose.yml compose.debug.yml docker scripts \
    package.json pnpm-lock.yaml pnpm-workspace.yaml vite.config.ts commitlint.config.cjs \
    api app packages/api-codegen packages/theme charts/kaiten charts/kaiten-infra "$@" \
    ':(top,exclude)api/ee' ':(top,exclude)app/ee' ':(top,exclude)app/.kaiten-cloud' \
    ':(top,exclude)docker/config/local-saas-db.sql' \
    ':(top,exclude)charts/kaiten/files/retained-saas' \
    ':(top,exclude)charts/kaiten/templates/retained-saas'
