#!/bin/sh
# Run from the fresh container build workspace with dependencies prepared.
set -eu
edition=${KAITEN_BUILD_EDITION:-community}
case "$edition" in
    community) KAITEN_CONSOLE_EDITION=ce; assets=app/dist ;;
    cloud) KAITEN_CONSOLE_EDITION=cloud; assets=app/.kaiten-cloud/dist ;;
    *) echo 'expected KAITEN_BUILD_EDITION=community or cloud' >&2; exit 1 ;;
esac
[ ! -e console-out ] && [ ! -L console-out ] || { echo 'console-out already exists' >&2; exit 1; }
# Dependency verification can reinstall the workspace when it finds drift.
# The deps stage alone owns install; generate and build must use its pin.
export KAITEN_CONSOLE_EDITION PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false
pnpm --dir app generate
pnpm --dir app build
test -s "$assets/index.html"
sh scripts/package-license-notices.sh "$edition" app "$assets/legal/license-notices"
mv "$assets" console-out
