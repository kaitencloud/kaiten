import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { assertCommunityModule, consoleInputs } from '../console-edition.mts';

const root = fileURLToPath(new URL('../', import.meta.url));

test('a clean CE input requires no EE files and keeps physical route defaults', () => {
  const clean = mkdtempSync(join(tmpdir(), 'kaiten-ce-input-'));
  try {
    assert.deepEqual(consoleInputs(clean, 'ce'), {
      cloud: false,
      edition: resolve(clean, 'src/lib/edition/community.ts'),
      locales: resolve(clean, 'src/lib/i18n/community-locales.ts'),
      router: { target: 'react', autoCodeSplitting: true },
      routeTree: resolve(clean, 'src/routeTree.gen.ts'),
      tsconfig: resolve(clean, 'tsconfig.json'),
    });
    assert.throws(() => consoleInputs(clean, 'cloud'), /requires app\/ee/);
    assert.throws(() => consoleInputs(clean, 'ee'), /must be ce or cloud/);
  } finally {
    rmSync(clean, { recursive: true, force: true });
  }
});

test('explicit Cloud adds its own routes to the shared ones and separates its build artifacts', (t) => {
  // The edition control test must also run in a clean CE source export.
  const fixture = mkdtempSync(join(tmpdir(), 'kaiten-mixed-input-'));
  t.after(() => rmSync(fixture, { force: true, recursive: true }));
  mkdirSync(join(fixture, 'ee'));
  writeFileSync(join(fixture, 'ee/tsconfig.json'), '{}');
  const firstCE = consoleInputs(fixture, 'ce');
  const cloud = consoleInputs(fixture, 'cloud');
  assert.ok(cloud.cloud);
  assert.deepEqual(cloud.router, {
    ...firstCE.router,
    generatedRouteTree: cloud.routeTree,
    tmpDir: resolve(fixture, '.kaiten-cloud/router-tmp'),
    // Every shared route where the CE tree finds it, and app/ee/routes merged in.
    virtualRouteConfig: {
      type: 'root',
      file: '__root.tsx',
      children: [
        { type: 'physical', directory: '.', pathPrefix: '' },
        { type: 'physical', directory: '../../ee/routes', pathPrefix: '' },
      ],
    },
  });
  assert.equal(cloud.edition, resolve(fixture, 'ee/edition.ts'));
  assert.equal(cloud.locales, resolve(fixture, 'ee/locales/index.ts'));
  const output = resolve(fixture, '.kaiten-cloud');
  for (const path of [
    cloud.routeTree,
    cloud.router.tmpDir,
    cloud.cacheDir,
    cloud.outDir,
  ]) {
    assert.ok(!relative(output, path).startsWith('..'), path);
  }
  assert.equal(cloud.router.generatedRouteTree, cloud.routeTree);
  assert.equal(cloud.tsconfig, resolve(fixture, 'ee/tsconfig.json'));
  assert.deepEqual(consoleInputs(fixture, 'ce'), firstCE);
  if (process.env.KAITEN_CONSOLE_EDITION === undefined) {
    assert.deepEqual(consoleInputs(fixture), firstCE);
  }
});

test('the image stages only the selected static output and notices', (t) => {
  const script = resolve(root, 'scripts/build-container.sh');
  const notices = ['LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md', 'TRADEMARKS.md'];
  for (const [setting, expected, hasEE] of [
    ['community', 'ce', false], ['community', 'ce', true],
    ['cloud', 'cloud', true], ['cloud', null, false], ['invalid', null, false],
  ]) {
    const workspace = mkdtempSync(join(tmpdir(), 'kaiten-console-image-'));
    t.after(() => rmSync(workspace, { force: true, recursive: true }));
    mkdirSync(join(workspace, 'scripts'));
    copyFileSync(resolve(root, '../scripts/package-license-notices.sh'),
      join(workspace, 'scripts/package-license-notices.sh'));
    for (const file of notices) writeFileSync(join(workspace, file), file);
    if (hasEE) {
      mkdirSync(join(workspace, 'app/ee'), { recursive: true });
      writeFileSync(join(workspace, 'app/ee/LICENSE'), 'Cloud terms');
    }
    for (const output of ['app/dist', 'app/.kaiten-cloud/dist']) {
      mkdirSync(join(workspace, output), { recursive: true });
      writeFileSync(join(workspace, output, 'index.html'), 'other edition');
    }
    writeFileSync(join(workspace, 'pnpm'), `#!/bin/sh
set -eu
[ "$1 $2" = '--dir app' ]
[ "$PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN" = false ]
case "$3" in
  generate) printf '%s' "$KAITEN_CONSOLE_EDITION" > generated ;;
  build)
    [ "$(cat generated)" = "$KAITEN_CONSOLE_EDITION" ]
    case "$KAITEN_CONSOLE_EDITION" in
      ce) output=app/dist ;;
      cloud) output=app/.kaiten-cloud/dist ;;
      *) exit 1 ;;
    esac
    printf '%s' "$KAITEN_CONSOLE_EDITION" > "$output/index.html"
    ;;
  *) exit 1 ;;
esac
`, { mode: 0o700 });
    const result = spawnSync('/bin/sh', [script], {
      cwd: workspace,
      env: { PATH: workspace + ':/usr/bin:/bin', KAITEN_BUILD_EDITION: setting, KAITEN_CONSOLE_EDITION: 'invalid-inherited' },
      encoding: 'utf8',
      timeout: 5000,
    });
    if (expected === null) {
      assert.equal(result.status, 1);
      assert.match(result.stderr, setting === 'cloud' ? /missing app\/ee\/LICENSE/ : /expected KAITEN_BUILD_EDITION/);
      assert.ok(!existsSync(join(workspace, 'console-out')));
      if (setting === 'invalid') assert.ok(!existsSync(join(workspace, 'generated')));
    } else {
      assert.equal(result.status, 0, result.stderr);
      assert.equal(readFileSync(join(workspace, 'console-out/index.html'), 'utf8'), expected);
      const legal = join(workspace, 'console-out/legal/license-notices');
      for (const file of notices) assert.equal(readFileSync(join(legal, file), 'utf8'), file);
      const ee = join(legal, 'LICENSE-EE');
      if (setting === 'cloud') assert.equal(readFileSync(ee, 'utf8'), 'Cloud terms');
      else assert.ok(!existsSync(ee));
    }
  }
});

test('the CE module guard detects a contaminated module graph', () => {
  const clean = consoleInputs(root, 'ce');
  assert.doesNotThrow(() => assertCommunityModule(root, clean.routeTree));
  for (const file of ['ee/features/leaked.css?url', '.kaiten-cloud/routeTree.gen.ts']) {
    assert.throws(
      () => assertCommunityModule(root, resolve(root, file)),
      /cannot bundle Cloud console inputs/,
    );
  }
});
