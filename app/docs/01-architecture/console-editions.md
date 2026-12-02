# Console edition inputs

The default Community console uses physical discovery of `src/routes` and
keeps the generated `src/routeTree.gen.ts` and `dist/` paths. A clean CE source
export does not contain `app/ee`. Do not use a mixed checkout or reuse a Cloud
builder/cache for CE packaging; selecting CE in Vite is not a source export.

In a workspace with the pinned dependencies and generated shared API client
already prepared, run these from `app/`:

```sh
pnpm run build
KAITEN_CONSOLE_EDITION=cloud pnpm run build
KAITEN_CONSOLE_EDITION=cloud pnpm run dev
KAITEN_CONSOLE_EDITION=cloud pnpm run serve
```

For the local-dev wrapper (`app/scripts/local-dev.mjs`), use `--edition cloud`.
The wrapper defaults to `ce` and ignores an inherited `KAITEN_CONSOLE_EDITION`.

Cloud composes one virtual input for the existing TanStack Router plugin:
mount the physical routes unchanged under the same root, then add the demo
status leaf. Vite and the edition-selected TypeScript config resolve the same
route-tree import in the shared entrypoint. Cloud route generation, temporary
files, Vite cache and build output stay in ignored `.kaiten-cloud/`. If running
`typecheck` separately, select the same edition after generating its route tree.
The shared REST and GraphQL codegen inputs are unchanged; the pilot adds no
codegen. Keep `public/` shared-only and import Cloud CSS/assets from Cloud
source. The shared Tailwind entry does not scan the EE source or output tree.

The shared `app/Dockerfile` uses the same `KAITEN_BUILD_EDITION=cloud` build
argument as the backend roles. The builder stages only the selected static
output for nginx. Community release jobs use the default argument and the
clean CE export. No Cloud registry or publication configuration is implied.

The local pilot is at `/settings/demo-status`. Use it with the Cloud backend
and a signed-in sandbox organization. It reads `GET /api/demo/status` via the
existing session transport, with no client-supplied tenant or extra entitlement.
Only the server decides sandbox admission. The Cloud build does not show the
existing seed/reset controls against the status-only backend. The Apache
screens and routes remain in shared source and CE behavior is unchanged.

## Release build comparison

Run only in a disposable copy of the candidate, with the exact frozen lockfile,
prepared Node/pnpm dependencies and built theme, no Git metadata or local env
files or inherited application settings, and no pre-existing build outputs.
The default router run regenerates
the tracked CE tree. For release asset parity, also put the two pinned CEL
outputs in `app/public/wasm` first: `cel-engine.js` and `cel-engine_bg.wasm`.
Plain `build` does not generate them. Do not substitute nearby tool versions for
an exact build check.

```sh
# From the prepared disposable workspace root, not the review worktree.
set -eu
if [ -e .git ] || [ -L .git ] || [ -e app/dist ] || [ -e app/.kaiten-cloud ]; then
  echo 'Use a fresh disposable copy with no Git metadata or build outputs' >&2
  exit 1
fi
test -f pnpm-lock.yaml
test -d app/ee
test -s app/public/wasm/cel-engine.js
test -s app/public/wasm/cel-engine_bg.wasm
hold=$(mktemp -d)
unset KAITEN_CONSOLE_EDITION ANALYZE
export PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false
mv app/ee "$hold/ee"
pnpm --dir app run generate
pnpm --dir app run build
cp app/src/routeTree.gen.ts "$hold/ce.tree.ts"
mv app/dist "$hold/ce.dist"
mv "$hold/ee" app/ee
KAITEN_CONSOLE_EDITION=cloud pnpm --dir app run build
pnpm --dir app run build
cmp "$hold/ce.tree.ts" app/src/routeTree.gen.ts
diff -qr "$hold/ce.dist" app/dist
```

Keep `app/.kaiten-cloud` present for the last CE build. Compare shared route
IDs, parents and input hashes across the two trees and verify that only
Cloud has the typed, lazy-loaded `/settings/demo-status` leaf. Check CE chunks,
CSS, any maps, and copied public assets for Cloud-only inputs (for example,
`cloud-demo-status-panel`). `/demo/status` is not a leakage marker; shared
Community code already uses that API. Keep the exact input and output
hashes with the test record. These checks do not certify OCI layers,
publication, or a remote cache.
