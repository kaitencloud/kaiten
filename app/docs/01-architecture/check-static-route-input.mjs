import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [storePath] = process.argv.slice(2);
assert(storePath, 'Pass the local pnpm store path; see static-route-input-spike.md');
const store = resolve(storePath);

// Exact virtual-file-routes 1.162.0 dist/esm/api.js from the pnpm v10 store.
// It has no runtime imports; load the verified blob without linking a workspace.
const integrity =
  'dtoe8a0qMGE/9F5ve2xJFcORX5YW9Ek+jo2mHIUQQ9nZzacdGmUlqm2Wc9H2uc50u4uMHE24XdWaOs+hAjsBCw==';
const hash = Buffer.from(integrity, 'base64').toString('hex');
const virtualApi = await readFile(join(store, 'v10/files', hash.slice(0, 2), hash.slice(2)));
assert.equal(createHash('sha512').update(virtualApi).digest('base64'), integrity);
const { physical, rootRoute, route } = await import(
  `data:text/javascript;base64,${virtualApi.toString('base64')}`
);

// Use only already materialized packages, without an install or a workspace link.
async function cachedPackage(scope, name, version) {
  const dir = join(store, 'v11/links', scope ?? '@', name, version);
  const [entry] = (await readdir(dir)).sort();
  assert(entry, `No cached ${name}@${version} under ${dir}`);
  const root = join(dir, entry, 'node_modules', scope ?? '', name);
  const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  assert.equal(manifest.version, version);
  return root;
}

const tailwind = await cachedPackage(null, 'tailwindcss', '4.3.3');
const oxide = await cachedPackage('@tailwindcss', 'oxide-darwin-arm64', '4.3.3');
const typescript = await cachedPackage('@typescript', 'typescript-darwin-arm64', '7.0.2');
const { compile } = await import(pathToFileURL(join(tailwind, 'dist/lib.mjs')));
const { Scanner } = createRequire(import.meta.url)(join(oxide, 'tailwindcss-oxide.darwin-arm64.node'));
const tsc = join(typescript, 'lib/tsc');
assert.match(execFileSync(tsc, ['--version'], { encoding: 'utf8' }), /^Version 7\.0\.2\s*$/);

const endpoint = '/route-spike-cloud';
const cloudFile = 'route-spike-cloud.ts';
const cloudAsset = 'route-spike-cloud.txt';
const cloudClass = 'z-[60422]';
const sharedOptions = { target: 'react', autoCodeSplitting: true };

// Candidate plugin input, not a generated route tree. CE keeps physical discovery.
function routeInput(cloud) {
  if (!cloud) return sharedOptions;
  return {
    ...sharedOptions,
    routesDirectory: './src',
    virtualRouteConfig: rootRoute('routes/__root.tsx', [
      physical('routes'),
      route(endpoint, cloudFile),
    ]),
  };
}

const scratch = await realpath(await mkdtemp(join(tmpdir(), 'kaiten-static-route-input-')));

async function runFixture(name, { cloud = false, polluted = false } = {}) {
  const input = routeInput(cloud);
  const root = join(scratch, name);
  const shared = {
    'src/routes/__root.tsx': 'export const fixtureRoot = true;',
    'src/routes/index.tsx': 'export const sharedClass = "z-[60421]";',
    'public/shared.txt': 'shared',
  };
  const cloudOnly = {
    [`src/${cloudFile}`]: `export const fixtureClass = '${cloudClass}';`,
    [`public/${cloudAsset}`]: 'synthetic Cloud asset',
  };
  const files = { ...shared, ...(input.virtualRouteConfig || polluted ? cloudOnly : {}) };
  for (const [file, body] of Object.entries(files)) {
    const path = join(root, file);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body);
  }

  const compiler = await compile('@import "tailwindcss";', {
    base: root,
    loadStylesheet: async () => ({
      path: join(tailwind, 'index.css'),
      base: tailwind,
      content: await readFile(join(tailwind, 'index.css'), 'utf8'),
    }),
  });
  assert.equal(compiler.root, null);
  const scanner = new Scanner({ sources: [{ base: root, pattern: '**/*', negated: false }] });
  const css = compiler.build(scanner.scan());
  assert.match(css, /z-index: 60421\b/);

  await writeFile(join(root, 'tsconfig.json'), JSON.stringify({
    include: ['src/**/*.ts', 'src/**/*.tsx'],
    compilerOptions: {
      strict: true,
      target: 'ES2022',
      jsx: 'react-jsx',
      types: [],
      rootDir: 'src',
      outDir: 'out',
      declaration: true,
      sourceMap: true,
      inlineSources: true,
      noEmitOnError: true,
    },
  }));
  const listedFiles = execFileSync(tsc, ['-p', '.', '--listFiles'], { cwd: root, encoding: 'utf8' });
  const out = join(root, 'out');
  const artifacts = {};
  const outputs = await readdir(out, { recursive: true, withFileTypes: true });
  for (const file of outputs.filter((entry) => entry.isFile())) {
    const path = join(file.parentPath, file.name);
    artifacts[relative(out, path)] = await readFile(path, 'utf8');
  }
  const assets = {};
  for (const file of await readdir(join(root, 'public'))) {
    assets[file] = await readFile(join(root, 'public', file), 'utf8');
  }
  const types = listedFiles
    .split(/\r?\n/)
    .filter((file) => file.startsWith(`${root}/`))
    .map((file) => relative(root, file));
  return { input, css, types, artifacts, assets };
}

function findCloudMarkers({ css, types, artifacts, assets }) {
  const outputs = Object.entries(artifacts);
  const maps = outputs
    .filter(([file]) => file.endsWith('.map'))
    .map(([, contents]) => JSON.parse(contents));
  return {
    css: /z-index: 60422\b/.test(css),
    types: types.includes(`src/${cloudFile}`),
    declaration: outputs.some(([file, contents]) => file.endsWith('.d.ts') && contents.includes(cloudClass)),
    js: outputs.some(([file, contents]) => file.endsWith('.js') && contents.includes(cloudClass)),
    map: maps.some(({ sources, sourcesContent }) =>
      sources.some((source) => source.endsWith(`/${cloudFile}`)) ||
      sourcesContent?.some((contents) => contents?.includes(cloudClass)),
    ),
    publicInput: Object.hasOwn(assets, cloudAsset),
  };
}

function assertCleanCE(snapshot) {
  assert.deepEqual(snapshot.input, sharedOptions);
  const leaks = Object.entries(findCloudMarkers(snapshot))
    .filter(([, present]) => present)
    .map(([name]) => name);
  assert.equal(leaks.length, 0, `Cloud markers in CE: ${leaks.join(', ')}`);
}

try {
  const ce = await runFixture('ce');
  assertCleanCE(ce);
  const cloud = await runFixture('cloud', { cloud: true });
  assert.deepEqual(cloud.input.virtualRouteConfig, {
    type: 'root', file: 'routes/__root.tsx', children: [
      { type: 'physical', directory: 'routes', pathPrefix: '' },
      { type: 'route', file: cloudFile, path: endpoint, children: undefined },
    ],
  });
  assert(Object.values(findCloudMarkers(cloud)).every(Boolean));
  const ceAgain = await runFixture('ce-again');
  assertCleanCE(ceAgain);
  assert.deepEqual(ceAgain, ce);

  const pollutedCE = await runFixture('polluted-ce', { polluted: true });
  assert.throws(
    () => assertCleanCE(pollutedCE),
    /Cloud markers in CE: css, types, declaration, js, map, publicInput/,
  );
  console.log('PASS: CE → Cloud → CE inputs; CSS, TS, JS/maps and public-input checks reject polluted CE.');
} finally {
  await rm(scratch, { recursive: true, force: true });
}
