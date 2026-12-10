#!/bin/sh
# Run from the source root. Stage only the notices for the selected build.
set -eu
if [ "$#" -ne 3 ]; then
    echo 'usage: package-license-notices.sh <community|cloud> <api|app> <destination>' >&2
    exit 2
fi
edition=$1
component=$2
destination=$3
case "$component" in
    api|app) ;;
    *) echo 'expected license notice component api or app' >&2; exit 2 ;;
esac
case "$edition" in
    community) ;;
    cloud) test -s "$component/ee/LICENSE" || { echo "missing $component/ee/LICENSE" >&2; exit 1; } ;;
    *) echo 'expected license notice edition community or cloud' >&2; exit 2 ;;
esac
mkdir -p "$(dirname "$destination")"
mkdir "$destination"
cp LICENSE NOTICE THIRD_PARTY_NOTICES.md TRADEMARKS.md "$destination/"
if [ "$edition" = cloud ]; then
    cp "$component/ee/LICENSE" "$destination/LICENSE-EE"
fi
