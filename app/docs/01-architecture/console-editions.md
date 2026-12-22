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

Both editions discover the physical routes of `src/routes` and use the same
root layout. The Cloud edition also merges in its own routes from `ee/routes`
(a `virtualRouteConfig` in `console-edition.mts`): a Cloud route sits under the
layouts of the shared routes its path names, and no shared route changes its id
or its parent, so the Community tree stays the one `src/routeTree.gen.ts` holds.
The shared entrypoint resolves the route tree selected by Vite and its matching
TypeScript config. Cloud route generation, temporary files, Vite cache and
build output stay in ignored `.kaiten-cloud/`. If running
`typecheck` separately, select the same edition after generating its route tree.
The shared REST and GraphQL codegen inputs are unchanged. Keep `public/`
shared-only and import Cloud CSS/assets from Cloud
source. The shared Tailwind entry does not scan the EE source or output tree.

## What an edition adds to a shared screen

A shared screen that the Cloud edition extends leaves a place for it, and
renders that place in both editions. The places are declared once, in
`src/lib/edition/types.ts` (`ConsoleEdition`), and the screen reads them from
`@/lib/edition`:

```tsx
const { Connect } = edition.stripeConnector;
// …
<Connect />
```

A place can also be text. The shared screen then says it in its own,
edition-neutral words, and an edition that has words of its own gives the key
of its text (see [An edition's own text](#an-editions-own-text)), which the
screen shows instead. `stripeConnector.oauthWording` is one: the Stripe page
speaks of "an authorization Stripe granted", and the Cloud edition, whose OAuth
connection is its Stripe App, says "Kaiten's Stripe App"
(`features/connectors/stripe/utils/stripe-oauth-wording.ts` picks the key). A
text place is a record of keys rather than a hook or a component: some of its
texts are not JSX (an input's placeholder, a toast built in a submit handler).

`@edition`, which `@/lib/edition` re-exports, is resolved at build time like
`@route-tree`: to `src/lib/edition/community.ts` for the Community edition,
which fills every place with nothing, and to `ee/edition.ts` for the Cloud one,
which fills them with its components (`satisfies ConsoleEdition`). Who may
import what is written with the other rules, under
[Import rules](../AI_CONTEXT.md#import-rules): only features and routes render a
place (`edition-place`), and nothing but `src/lib/edition/index.ts` imports
`@edition` (lint). Shared code never imports `ee/`: the Community build refuses
to bundle it (`assertCommunityModule`, above). A place takes plain values as
props: the component of an edition reads anything else where any screen would
(a domain's hooks, the generated client), so the contract names no feature type
and the shared code depends on no edition. `check:architecture` reads `src/`
only: `ee/` keeps the same rules by review, and lint treats `ee/routes` as
routes.

To add one: declare the place in `ConsoleEdition`, fill it with nothing in
`community.ts` and with the Cloud component in `ee/edition.ts`, and render it
where the shared screen leaves it. For a text place, give the shared screen a
neutral key of the shared locales as the fallback, leave the place empty in
`community.ts`, and give `ee/edition.ts` keys of `ee/locales`.
`app/ee/README.md` describes the Cloud side.

## An edition's own text

The text only the Cloud edition shows lives in `ee/locales/en.ts` and `fr.ts`,
under roots of its own (`Cloud.*`), never in the shared locales: a Community
build ships none of it. `@edition-locales` is resolved like `@edition`: to
`src/lib/i18n/community-locales.ts` (no text) for the Community edition, to
`ee/locales/index.ts` for the Cloud one. `src/lib/i18n/resources.ts` merges it
into the one `translation` namespace when i18n starts, and is the only file
that imports the alias (lint): every other file translates with `t()`. It is
there from the start, not added when a Cloud screen loads, because a route's
`beforeLoad` title is read with `i18n.t` from the eager route tree, and a key
registered later would stay raw. Shared code never names a `Cloud.*` key:
`check:i18n-keys` checks the files of `src/` against the shared locales only.

## Checks of the Cloud edition

The App CI jobs check the Community console. Its i18n checks read `ee/locales`
too, where `app/ee` is checked out: `check:i18n-parity` compares its English and
French and refuses a root the shared locales use, and `check:i18n-keys` checks
the files of `ee/` against both texts. Its `Cloud Console` job checks the
other: the edition inputs (`node --test scripts/console-edition.test.mjs`), a
Cloud build, which writes the Cloud route tree and type-checks with
`ee/tsconfig.json`, the lint of `ee/` and the unit tests under `ee/`. Run the
same from `app/`:

```sh
KAITEN_CONSOLE_EDITION=cloud pnpm run build
KAITEN_CONSOLE_EDITION=cloud pnpm exec vp lint ee
KAITEN_CONSOLE_EDITION=cloud pnpm exec vp test run --project=unit ee/
```

Unit tests under `ee/` run only in the Cloud edition (`vite.config.ts` includes
them then). The shared tests run in either: they say nothing of what an edition
renders in its places, which its own tests cover.

The shared `app/Dockerfile` uses the same `KAITEN_BUILD_EDITION=cloud` build
argument as the backend roles. The builder stages only the selected static
output for nginx. Community release jobs use the default argument and the
clean CE export. No Cloud registry or publication configuration is implied.

The existing demo banner and Settings controls follow the same
`demo-sandbox` flag in both editions. They use the existing demo API; the
server remains responsible for sandbox admission.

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
IDs and parents across the two trees. They should match. Check CE chunks,
CSS, any maps, and copied public assets for EE inputs, and for the Cloud's
text: `grep -rE "Stripe App|app Stripe|Kaiten’s app|Cloud\.StripeApp|ConnectorAuthorization" app/dist`
finds nothing in a CE build, and the Cloud build holds "Connect with the
Stripe App". `/demo/status` is not a leakage marker; shared Community code
already uses that API, and neither is "Kaiten Cloud", which shared text names. Keep the exact input and output
hashes with the test record. These checks do not certify OCI layers,
publication, or a remote cache.
