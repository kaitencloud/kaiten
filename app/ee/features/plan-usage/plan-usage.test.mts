import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { assertCommunityModule, consoleInputs } from '../../../console-edition.mts';
import { createPlanUsageReader } from './plan-usage.api.ts';

const projection = {
  licenseSlug: 'starter',
  subscriptionStatus: null,
  metrics: [
    { slug: 'seats', limit: 5, used: 0 },
    { slug: 'ai_credits', limit: null, used: null },
  ],
};

const freshSignal = () => new AbortController().signal;

test('only one typed, no-store read on the tenant transport; discard unknown fields', async () => {
  let calls = 0;
  const signal = freshSignal();
  const read = createPlanUsageReader(async (request) => {
    calls++;
    assert.deepEqual(request, {
      url: '/cloud/account/plan-usage',
      cache: 'no-store',
      signal,
      redirect: 'error',
    });
    return {
      status: 200,
      body: {
        ...projection,
        metrics: projection.metrics.map((row) => ({ ...row, provenance: 'private' })),
        customer: { email: 'synthetic@example.invalid' },
        token: 'synthetic-bearer-marker',
      },
    };
  });
  assert.deepEqual(await read(signal), { kind: 'ok', data: projection });
  assert.equal(calls, 1);
});

test('distinguishes absence, denial, unregistered route and transient outage; no fallback', async () => {
  const responses = [
    { status: 401, body: undefined },
    { status: 403, body: { code: 'PlanUsage.AdminRequired' } },
    { status: 404, body: { code: 'PlanUsage.NoBinding' } },
    { status: 404, body: 'unknown route' },
    { status: 503, body: { detail: 'synthetic upstream diagnostic' } },
    { status: 200, body: projection },
  ];
  let count = 0;
  const read = createPlanUsageReader(async () => {
    if (count++ === 5) throw new Error('synthetic transport failure');
    return responses.shift()!;
  });
  for (const kind of ['signed-out', 'denied', 'no-binding', 'unavailable', 'unavailable', 'unavailable']) {
    assert.deepEqual(await read(freshSignal()), { kind });
  }
  assert.deepEqual(await read(freshSignal()), { kind: 'ok', data: projection });
  assert.equal(count, 7);
});

test('rejects malformed and unbounded projections without showing partial data', async () => {
  for (const body of [
    undefined,
    { ...projection, licenseSlug: 'starter\n' },
    { ...projection, subscriptionStatus: 'UNKNOWN' },
    { ...projection, metrics: Array(65).fill(projection.metrics[0]) },
    { ...projection, metrics: [projection.metrics[0], projection.metrics[0]] },
    { ...projection, metrics: [{ slug: 'seats', used: 0 }] },
    { ...projection, metrics: [{ slug: 'seats', limit: -1, used: 0 }] },
    { ...projection, metrics: [{ slug: 'seats', limit: 1, used: Infinity }] },
  ]) {
    const read = createPlanUsageReader(async () => ({ status: 200, body }));
    assert.deepEqual(await read(freshSignal()), { kind: 'unavailable' });
  }
});

test('drops a late response after the caller invalidates the read (e.g. org switch)', async () => {
  const controller = new AbortController();
  let calls = 0;
  const read = createPlanUsageReader(async () => {
    calls++;
    controller.abort();
    return { status: 200, body: projection }; // Simulate a transport ignoring abort.
  });
  await assert.rejects(read(controller.signal), { name: 'AbortError' });
  await assert.rejects(read(controller.signal), { name: 'AbortError' });
  assert.equal(calls, 1);
});

test('CE rejects the candidate; Cloud keeps the shared Plan route and does not select it', () => {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const ce = consoleInputs(root, 'ce');
  assert.equal(ce.cloud, false);
  assert.throws(() => assertCommunityModule(root, resolve(root, 'ee/features/plan-usage/plan-usage.api.ts')));
  const cloud = consoleInputs(root, 'cloud');
  assert.ok(cloud.cloud);
  assert.deepEqual(cloud.router.virtualRouteConfig.children, [
    { type: 'physical', pathPrefix: '', directory: 'routes' },
    { type: 'route', path: '/settings/demo-status', file: '../ee/routes/demo-status.tsx' },
  ]);
  assert.deepEqual(consoleInputs(root, 'ce'), ce);
  const sharedRoute = readFileSync(resolve(root, 'src/routes/settings/plan.tsx'), 'utf8');
  assert.ok(sharedRoute.includes("createFileRoute('/settings/plan')"));
  assert.ok(sharedRoute.includes('validateSearch:'));
  assert.ok(sharedRoute.includes('<PlanPageContent'));
  assert.ok(!sharedRoute.includes('plan-usage'));
});
