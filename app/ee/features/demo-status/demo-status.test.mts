import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeDemoStatus } from './demo-status.ts';

test('only a confirmed sandbox gets run state', () => {
  assert.equal(
    decodeDemoStatus({ is_demo: false, seeded: true, seeding: true }),
    'notSandbox',
  );
  assert.equal(
    decodeDemoStatus({ is_demo: true, seeded: false, seeding: true }),
    'running',
  );
  assert.equal(
    decodeDemoStatus({ is_demo: true, seeded: true, seeding: true }),
    'running',
  );
  assert.equal(
    decodeDemoStatus({ is_demo: true, seeded: true, seeding: false }),
    'seeded',
  );
  assert.equal(
    decodeDemoStatus({ is_demo: true, seeded: false, seeding: false }),
    'notSeeded',
  );
});

test('malformed and non-JSON API responses cannot look like a successful status', () => {
  for (const body of [
    null,
    undefined,
    '<html>',
    {},
    { is_demo: true },
    { is_demo: false, seeded: 'false', seeding: false },
  ]) {
    assert.throws(() => decodeDemoStatus(body), /Invalid demo status response/);
  }
});
