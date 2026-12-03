# Static route input: offline spike

At `da52d1bf`, `app/vite.config.ts` uses `tanstackRouter({ target: 'react',
  autoCodeSplitting: true })`, discovering `src/routes` and generating
`src/routeTree.gen.ts`. `src/main.tsx` imports that tree. The spike leaves all of
this and `public/` unchanged.

The candidate is a **build input**, not a runtime switch. Keep the CE options
unchanged. In a scratch Cloud build, try `routesDirectory: './src'` and pass a
`virtualRouteConfig` with the existing `routes/__root.tsx`, a zero-prefix
`physical('routes')` mount, and one explicit synthetic file route. The cached,
lockfile-matching `@tanstack/virtual-file-routes` 1.162.0 constructs those
objects. The cached **older** generator (1.167.18) accepts the object or a config
path and mounts physical directories relative to `routesDirectory`. That is
source evidence for trying the seam, not proof that the current generator
preserves the existing route graph or that its splitter handles the leaf.

## Run the cache-only fixture

From this repository root, with Node 24 and the pre-existing macOS arm64 pnpm
store containing the virtual-route blob (v10), Tailwind compiler/native scanner
4.3.3 and native TypeScript 7.0.2 (v11 links):

```sh
node app/docs/01-architecture/check-static-route-input.mjs "$HOME/Library/pnpm/store"
```

The check uses isolated scratch roots in the OS temporary directory and removes them on completion. It
compares CE → Cloud → CE recipe inputs, CSS, the TypeScript program file list,
emitted JS/declarations/source maps, and the `public/` input inventory. The
source files are marker modules, not executable TanStack routes. The check does
**not** generate routes, run Vite's asset copy, or bundle the app. The negative
case keeps CE router options but puts synthetic Cloud inputs in its
scratch root. The pinned CSS scanner and the broad TypeScript include still see
the Cloud source, and the public inventory sees the asset: choosing a router
map alone cannot establish a clean CE build.

## Gate before changing product configuration

No workspace `node_modules` or generated API client was present. Resolution from
`app/vite.config.ts` returned `MODULE_NOT_FOUND` for the plugin, generator,
React Router and Vite+. The local pnpm content indexes/links and npm/Bun caches
checked did not contain the lockfile's router plugin 1.168.38, router generator
1.167.36, React Router 1.170.36 or Vite+ / Vite+ core 1.0.0. No nearby versions
were substituted.

With a prepared pinned workspace, run the actual plugin/build in isolated input
roots. Generate default CE against a clean baseline and compare its route tree;
after Cloud generation, repeat CE and compare the route tree and artifact hashes
with the first CE. Check that Cloud has precisely the added leaf (including its
typed path and split chunk), with shared IDs, nesting and loaders preserved.
Run codegen/type checks there and examine production and debug CSS, `public/`
copy, chunks and map sources/contents. The baseline Dockerfile copies all of
`app/` into its builder and the release workflow exports `mode=max` build cache:
check the allowlisted CE inputs, not just `dist/`. Also audit released tarballs,
image layers and caches and prove the guard with a polluted-input case. No
release-artifact or runtime/access proof was attempted here.
