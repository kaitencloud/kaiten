import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

test('explicit Cloud composes the shared root and one leaf without changing CE', (t) => {
  // The edition control test must also run in a clean CE source export.
  const fixture = mkdtempSync(join(tmpdir(), 'kaiten-mixed-input-'));
  t.after(() => rmSync(fixture, { force: true, recursive: true }));
  mkdirSync(join(fixture, 'ee/routes'), { recursive: true });
  writeFileSync(join(fixture, 'ee/routes/demo-status.tsx'), '// synthetic Cloud leaf');
  const firstCE = consoleInputs(fixture, 'ce');
  const cloud = consoleInputs(fixture, 'cloud');
  assert.ok(cloud.cloud);
  assert.deepEqual(cloud.router.virtualRouteConfig, {
    type: 'root',
    file: 'routes/__root.tsx',
    children: [
      { type: 'physical', pathPrefix: '', directory: 'routes' },
      {
        type: 'route',
        path: '/settings/demo-status',
        file: '../ee/routes/demo-status.tsx',
      },
    ],
  });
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

test('the image stages only the selected static output', (t) => {
  const script = resolve(root, 'scripts/build-container.sh');
  for (const [setting, expected] of [['community', 'ce'], ['cloud', 'cloud'], ['invalid', null]]) {
    const workspace = mkdtempSync(join(tmpdir(), 'kaiten-console-image-'));
    t.after(() => rmSync(workspace, { force: true, recursive: true }));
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
      assert.match(result.stderr, /expected KAITEN_BUILD_EDITION/);
      assert.throws(() => readFileSync(join(workspace, 'generated')));
    } else {
      assert.equal(result.status, 0, result.stderr);
      assert.equal(readFileSync(join(workspace, 'console-out/index.html'), 'utf8'), expected);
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
