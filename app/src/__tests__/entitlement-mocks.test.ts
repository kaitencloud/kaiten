import { describe, expect, it } from 'vite-plus/test';
import type { Entitlement } from '@/api-client';
import { createMockHandlers, undeclaredApiRequest } from '@/e2e/msw/handlers';
import type { E2EMswConfig } from '../../e2e/app/_support/contracts/msw-slots';
import {
  createCombinedEntitlementModel,
  createMonthlyCombinedEntitlementModel,
} from '../../e2e/app/entitlements/entitlements.scenarios';
import { createCombinedUsageInstancesModel } from '../../e2e/app/instances/instances.scenarios';
import { EntitlementAppModel } from '../../e2e/app/_support/model/entitlement-app-model';
import { server } from './msw-server';

// What the mocks standing in for the entitlements answer when one is written: a PUT
// replaces the entitlement, as the API does, so what the body leaves out is not kept.
// These read the answers off the wire, as the console does.

const API = 'http://api.test/api';

const entitlement = (
  slug: string,
  type: Entitlement['type'],
  extra: Partial<Entitlement> = {},
): Entitlement => ({
  aggregationMethod: 'SUM',
  createdAt: '2026-03-01T09:00:00.000Z',
  description: null,
  id: `entitlement-${slug}`,
  name: slug,
  slug,
  type,
  updatedAt: '2026-03-01T09:00:00.000Z',
  ...extra,
});

const install = (...entitlements: Entitlement[]) => {
  const config: E2EMswConfig = {
    entitlements: new EntitlementAppModel({ entitlements }).serializeForMsw(),
  };
  server.use(
    ...createMockHandlers(config, 'off', undefined, true),
    undeclaredApiRequest,
  );
};

const send = (method: string, path: string, body?: unknown) =>
  fetch(`${API}${path}`, {
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
    method,
  });

const read = async (slug: string) =>
  (await (await send('GET', `/entitlements/${slug}`)).json()) as Entitlement;

describe('the warning threshold of an entitlement, as the mocks keep it', () => {
  it('turns the warning off when a PUT leaves the threshold out, as the API does', async () => {
    install(
      entitlement('qa-requests', 'NUMBER', { warningThresholdPercent: 80 }),
    );

    const response = await send('PUT', '/entitlements/qa-requests', {
      aggregationMethod: 'SUM',
      description: 'Edited in the console',
      name: 'QA Requests',
      type: 'NUMBER',
    });

    expect(response.status).toBe(200);
    expect(await read('qa-requests')).toMatchObject({
      description: 'Edited in the console',
      warningThresholdPercent: 0,
    });
  });

  it('keeps the threshold a PUT sends', async () => {
    install(
      entitlement('qa-requests', 'NUMBER', { warningThresholdPercent: 80 }),
    );

    await send('PUT', '/entitlements/qa-requests', {
      aggregationMethod: 'SUM',
      name: 'QA Requests',
      type: 'NUMBER',
      warningThresholdPercent: 60,
    });

    expect((await read('qa-requests')).warningThresholdPercent).toBe(60);
  });

  it('gives an AI credit the same replacement, and a boolean the 0 the API returns for every type', async () => {
    install(
      entitlement('qa-ai-credits', 'NUMBER_AI_CREDIT', {
        warningThresholdPercent: 80,
      }),
      entitlement('qa-flag', 'BOOLEAN'),
    );

    await send('PUT', '/entitlements/qa-ai-credits', {
      aggregationMethod: 'SUM',
      name: 'QA AI credits',
      type: 'NUMBER_AI_CREDIT',
    });
    await send('PUT', '/entitlements/qa-flag', {
      name: 'QA flag',
      type: 'BOOLEAN',
    });

    expect((await read('qa-ai-credits')).warningThresholdPercent).toBe(0);
    expect((await read('qa-flag')).warningThresholdPercent).toBe(0);
  });

  it('refuses a threshold on a boolean or a config entitlement, 0 included, as the API does', async () => {
    install(entitlement('qa-flag', 'BOOLEAN'), entitlement('qa-config', 'CONFIG'));

    for (const [slug, type] of [
      ['qa-flag', 'BOOLEAN'],
      ['qa-config', 'CONFIG'],
    ] as const) {
      const response = await send('PUT', `/entitlements/${slug}`, {
        name: slug,
        type,
        warningThresholdPercent: 0,
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        code: 'UpdateEntitlement.InvalidEnforcementPolicyConfiguration',
      });
    }

    const created = await send('POST', '/entitlements', {
      name: 'Flag',
      type: 'BOOLEAN',
      warningThresholdPercent: 0,
    });
    expect(created.status).toBe(400);
    expect(await created.json()).toMatchObject({
      code: 'CreateEntitlement.InvalidEnforcementPolicyConfiguration',
    });
  });

  it('stores the threshold of an entitlement made with one', async () => {
    install();

    const created = (await (
      await send('POST', '/entitlements', {
        aggregationMethod: 'SUM',
        name: 'Requests',
        type: 'NUMBER',
        warningThresholdPercent: 75,
      })
    ).json()) as Entitlement;

    expect(created.warningThresholdPercent).toBe(75);
  });
});

// A combined entitlement (usageSource COMBINED_USAGE) is the weighted sum of the usage of its
// sources. The mocks refuse what the API refuses, in its order and with its codes, so that a screen
// that sends a source wrong is caught, and one that sends it right is never refused.
describe('a combined entitlement, as the mocks keep it', () => {
  const source = (slug: string, extra: Partial<Entitlement> = {}) =>
    entitlement(slug, 'NUMBER', { aggregationMethod: 'SUM', ...extra });
  const monthly = {
    resetAnchor: 'CALENDAR',
    resetPeriod: 'MONTH',
  } as const;
  const combined = (slug: string, extra: Partial<Entitlement> = {}) =>
    entitlement(slug, 'NUMBER', {
      sources: [
        { entitlementSlug: 'ai-credits', weight: '0.6' },
        { entitlementSlug: 'firecrawl-credits', weight: '0.4' },
      ],
      usageSource: 'COMBINED_USAGE',
      ...extra,
    });
  const create = (body: Record<string, unknown>) =>
    send('POST', '/entitlements', {
      aggregationMethod: 'SUM',
      name: 'Credits',
      type: 'NUMBER',
      usageSource: 'COMBINED_USAGE',
      ...body,
    });
  const refusal = async (response: Response) => ({
    code: ((await response.json()) as { code: string }).code,
    status: response.status,
  });

  it('is calculated unless it says combined, for a number, and has no usage source for the others', async () => {
    install();

    const number = (await (
      await send('POST', '/entitlements', { name: 'Seats', type: 'NUMBER' })
    ).json()) as Entitlement;
    const flag = (await (
      await send('POST', '/entitlements', { name: 'SSO', type: 'BOOLEAN' })
    ).json()) as Entitlement;

    expect(number.usageSource).toBe('CALCULATED_USAGE');
    expect(flag.usageSource).toBeUndefined();
  });

  it('is created from two sources: always a sum, with the weights as the API writes them, its sources alphabetical and the window they share', async () => {
    install(source('firecrawl-credits', monthly), source('ai-credits', monthly));

    const response = await create({
      sources: [
        { entitlementSlug: 'firecrawl-credits', weight: '0.40' },
        { entitlementSlug: 'ai-credits' },
      ],
    });

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      aggregationMethod: 'SUM',
      resetAnchor: 'CALENDAR',
      resetPeriod: 'MONTH',
      sources: [
        { entitlementSlug: 'ai-credits', weight: '1' },
        { entitlementSlug: 'firecrawl-credits', weight: '0.4' },
      ],
      usageSource: 'COMBINED_USAGE',
    });
  });

  it.each([
    [
      'fewer than two sources',
      { sources: [{ entitlementSlug: 'ai-credits' }] },
      422,
      'CreateEntitlement.CombinedSourcesRequired',
    ],
    [
      'a source named twice',
      {
        sources: [
          { entitlementSlug: 'ai-credits' },
          { entitlementSlug: 'ai-credits' },
        ],
      },
      422,
      'CreateEntitlement.CombinedSourceDuplicate',
    ],
    [
      'a weight of 0',
      {
        sources: [
          { entitlementSlug: 'ai-credits', weight: '0' },
          { entitlementSlug: 'firecrawl-credits' },
        ],
      },
      422,
      'CreateEntitlement.CombinedSourceWeightInvalid',
    ],
    [
      'a source that does not exist',
      {
        sources: [
          { entitlementSlug: 'ai-credits' },
          { entitlementSlug: 'ghost' },
        ],
      },
      404,
      'CreateEntitlement.SourceNotFound',
    ],
    [
      'a source that is combined itself',
      {
        sources: [
          { entitlementSlug: 'ai-credits' },
          { entitlementSlug: 'total' },
        ],
      },
      422,
      'CreateEntitlement.SourceIsCombined',
    ],
    [
      'a source that counts per resource',
      {
        sources: [
          { entitlementSlug: 'ai-credits' },
          { entitlementSlug: 'sources-per-competitor' },
        ],
      },
      422,
      'CreateEntitlement.SourceIsPerResource',
    ],
    [
      'a source that counts per resource and is averaged as well, which is told for what it is first',
      {
        sources: [
          { entitlementSlug: 'ai-credits' },
          { entitlementSlug: 'latency-per-resource' },
        ],
      },
      422,
      'CreateEntitlement.SourceIsPerResource',
    ],
    [
      'a source that is a flag',
      {
        sources: [
          { entitlementSlug: 'ai-credits' },
          { entitlementSlug: 'sso' },
        ],
      },
      422,
      'CreateEntitlement.SourceUnsupportedType',
    ],
    [
      'a source that is averaged',
      {
        sources: [
          { entitlementSlug: 'ai-credits' },
          { entitlementSlug: 'latency' },
        ],
      },
      422,
      'CreateEntitlement.SourceUnsupportedAggregation',
    ],
    [
      'sources on another window than the others',
      {
        sources: [
          { entitlementSlug: 'ai-credits' },
          { entitlementSlug: 'monthly-requests' },
        ],
      },
      422,
      'CreateEntitlement.SourceWindowMismatch',
    ],
    [
      'a window that is not the one of the sources',
      {
        resetAnchor: 'CALENDAR',
        resetPeriod: 'MONTH',
        sources: [
          { entitlementSlug: 'ai-credits' },
          { entitlementSlug: 'firecrawl-credits' },
        ],
      },
      422,
      'CreateEntitlement.CombinedWindowMismatch',
    ],
    [
      'an aggregation that is not a sum',
      {
        aggregationMethod: 'AVERAGE',
        sources: [
          { entitlementSlug: 'ai-credits' },
          { entitlementSlug: 'firecrawl-credits' },
        ],
      },
      422,
      'CreateEntitlement.CombinedAggregationMustBeSum',
    ],
    [
      'a threshold above 0',
      {
        sources: [
          { entitlementSlug: 'ai-credits' },
          { entitlementSlug: 'firecrawl-credits' },
        ],
        warningThresholdPercent: 50,
      },
      422,
      'CreateEntitlement.CombinedWarningThreshold',
    ],
  ])('refuses %s on creation', async (_name, body, status, code) => {
    install(
      source('ai-credits'),
      source('firecrawl-credits'),
      source('monthly-requests', monthly),
      source('latency', { aggregationMethod: 'AVERAGE' }),
      source('sources-per-competitor', { limitScope: 'RESOURCE' }),
      source('latency-per-resource', {
        aggregationMethod: 'AVERAGE',
        limitScope: 'RESOURCE',
      }),
      entitlement('sso', 'BOOLEAN'),
      combined('total'),
    );

    expect(await refusal(await create(body))).toEqual({ code, status });
  });

  it('refuses sources on an entitlement that is not combined, and a usage source on a flag', async () => {
    install(source('ai-credits'), source('firecrawl-credits'));

    expect(
      await refusal(
        await send('POST', '/entitlements', {
          name: 'Seats',
          sources: [{ entitlementSlug: 'ai-credits' }],
          type: 'NUMBER',
        }),
      ),
    ).toEqual({ code: 'CreateEntitlement.SourcesNotAllowed', status: 422 });
    // An empty list is nothing to refuse.
    expect(
      (
        await send('POST', '/entitlements', {
          name: 'Seats',
          sources: [],
          type: 'NUMBER',
        })
      ).status,
    ).toBe(201);
    expect(
      await refusal(
        await send('POST', '/entitlements', {
          name: 'SSO',
          type: 'BOOLEAN',
          usageSource: 'CALCULATED_USAGE',
        }),
      ),
    ).toEqual({
      code: 'CreateEntitlement.InvalidUsageSourceConfiguration',
      status: 400,
    });
  });

  it('is updated with its sources as a whole, and takes the window of the new ones, which is not a one-way door', async () => {
    install(
      source('firecrawl-credits'),
      source('ai-credits'),
      source('monthly-requests', monthly),
      source('monthly-exports', monthly),
      combined('credits'),
    );
    const put = (body: Record<string, unknown>) =>
      send('PUT', '/entitlements/credits', {
        aggregationMethod: 'SUM',
        name: 'Credits',
        type: 'NUMBER',
        usageSource: 'COMBINED_USAGE',
        ...body,
      });

    expect(
      (
        await put({
          sources: [
            { entitlementSlug: 'monthly-requests' },
            { entitlementSlug: 'monthly-exports', weight: '2' },
          ],
        })
      ).status,
    ).toBe(200);
    expect(await read('credits')).toMatchObject({
      resetAnchor: 'CALENDAR',
      resetPeriod: 'MONTH',
      sources: [
        { entitlementSlug: 'monthly-exports', weight: '2' },
        { entitlementSlug: 'monthly-requests', weight: '1' },
      ],
    });

    // And back to a lifetime counter: the stored window goes with the sources.
    await put({
      sources: [
        { entitlementSlug: 'ai-credits' },
        { entitlementSlug: 'firecrawl-credits' },
      ],
    });
    const back = await read('credits');
    expect(back.resetPeriod).toBeUndefined();
    expect(back.resetAnchor).toBeUndefined();
  });

  it('refuses an update that names no source, that changes where the usage comes from, or that names a window that is not the sources', async () => {
    install(source('firecrawl-credits'), source('ai-credits'), combined('credits'));
    const put = (body: Record<string, unknown>) =>
      send('PUT', '/entitlements/credits', {
        aggregationMethod: 'SUM',
        name: 'Credits',
        type: 'NUMBER',
        ...body,
      });

    expect(await refusal(await put({ usageSource: 'COMBINED_USAGE' }))).toEqual({
      code: 'UpdateEntitlement.CombinedSourcesRequired',
      status: 422,
    });
    expect(
      await refusal(await put({ usageSource: 'CALCULATED_USAGE' })),
    ).toEqual({ code: 'UpdateEntitlement.ImmutableUsageSource', status: 400 });
    expect(
      await refusal(
        await put({
          resetAnchor: 'CALENDAR',
          resetPeriod: 'MONTH',
          sources: [
            { entitlementSlug: 'ai-credits' },
            { entitlementSlug: 'firecrawl-credits' },
          ],
        }),
      ),
    ).toEqual({ code: 'UpdateEntitlement.CombinedWindowMismatch', status: 422 });
  });

  it('refuses, on an update, a source that counts per resource, and keeps the sources it has', async () => {
    install(
      source('firecrawl-credits'),
      source('ai-credits'),
      source('sources-per-competitor', { limitScope: 'RESOURCE' }),
      combined('credits'),
    );
    const put = (body: Record<string, unknown>) =>
      send('PUT', '/entitlements/credits', {
        aggregationMethod: 'SUM',
        name: 'Credits',
        type: 'NUMBER',
        usageSource: 'COMBINED_USAGE',
        ...body,
      });

    expect(
      await refusal(
        await put({
          sources: [
            { entitlementSlug: 'ai-credits', weight: '0.6' },
            { entitlementSlug: 'firecrawl-credits', weight: '0.4' },
            { entitlementSlug: 'sources-per-competitor' },
          ],
        }),
      ),
    ).toEqual({ code: 'UpdateEntitlement.SourceIsPerResource', status: 422 });
    expect((await read('credits')).sources).toEqual([
      { entitlementSlug: 'ai-credits', weight: '0.6' },
      { entitlementSlug: 'firecrawl-credits', weight: '0.4' },
    ]);
  });

  it('refuses to give an entitlement that a combined one sums a reset period, and a usage source to a flag', async () => {
    install(source('firecrawl-credits'), source('ai-credits'), combined('credits'), entitlement('sso', 'BOOLEAN'));

    expect(
      await refusal(
        await send('PUT', '/entitlements/firecrawl-credits', {
          aggregationMethod: 'SUM',
          name: 'Firecrawl',
          resetAnchor: 'CALENDAR',
          resetPeriod: 'MONTH',
          type: 'NUMBER',
        }),
      ),
    ).toEqual({ code: 'UpdateEntitlement.SourceWindowLocked', status: 422 });
    expect(
      await refusal(
        await send('PUT', '/entitlements/sso', {
          name: 'SSO',
          type: 'BOOLEAN',
          usageSource: 'CALCULATED_USAGE',
        }),
      ),
    ).toEqual({ code: 'UpdateEntitlement.ImmutableUsageSource', status: 400 });
  });

  it('refuses to delete an entitlement that a combined one sums, naming it and counting it, and deletes the combined one', async () => {
    install(source('firecrawl-credits'), source('ai-credits'), combined('credits'));

    const refused = await send('DELETE', '/entitlements/firecrawl-credits');
    const problem = (await refused.json()) as {
      code: string;
      detail: string;
      errors: Array<{ value: unknown }>;
    };

    expect(refused.status).toBe(409);
    expect(problem.code).toBe('DeleteEntitlement.InUseConflict');
    expect(problem.detail).toContain('credits');
    expect(problem.errors[0].value).toEqual({ combinedEntitlements: 1 });

    expect((await send('DELETE', '/entitlements/credits')).status).toBe(204);
    expect((await send('DELETE', '/entitlements/firecrawl-credits')).status).toBe(204);
  });
});

describe('a combined entitlement on an instance, as the mocks compute it', () => {
  const usageOf = async (catalogue = createCombinedEntitlementModel) => {
    const instances = createCombinedUsageInstancesModel();
    const entitlements = catalogue();
    server.use(
      ...createMockHandlers(
        {
          entitlements: entitlements.serializeForMsw(),
          instances: instances.serializeForMsw(),
        },
        'off',
        undefined,
        true,
      ),
      undeclaredApiRequest,
    );
    const rows = (await (
      await send('GET', '/instances/nagare-prod/entitlements/usage')
    ).json()) as Array<Record<string, any>>;

    return (slug: string) =>
      rows.find((row) => row.entitlementSlug === slug) as Record<string, any>;
  };

  it('appends the weighted sum of what the instance is granted, after the stored rows', async () => {
    const row = await usageOf();
    const credits = row('credits');

    expect(credits).toMatchObject({
      entitlementId: 'entitlement-credits',
      limit: { type: 'number', value: 1000 },
      limitCapExceededOveragePercent: 0,
      source: 'license',
      sources: [
        { entitlementSlug: 'ai-credits', limit: 1000, usage: 100, weight: '0.6' },
        { entitlementSlug: 'firecrawl-credits', limit: 1000, usage: 300, weight: '0.4' },
      ],
      value: { type: 'number', value: 180 },
    });
    expect(credits.provenance).toBeUndefined();
    expect(credits.reserved).toBeUndefined();
  });

  it('is unlimited as soon as one source is, and sums the usage all the same', async () => {
    const capacity = (await usageOf())('capacity');

    expect(capacity.limit.value).toBe(-1);
    expect(capacity.limitCapExceededOveragePercent).toBe(-1);
    expect(capacity.value.value).toBe(12);
  });

  it('gives no row to a combined entitlement none of whose sources is granted', async () => {
    // Throughput sums two monthly counters that Nagare Production is not granted.
    const row = await usageOf(createMonthlyCombinedEntitlementModel);

    expect(row('throughput')).toBeUndefined();
    expect(row('seats')).toBeDefined();
  });
});

// What the limit applies to, as the API keeps it: the number family has one, one counter for each
// instance unless it was made with one for each resource, and it never changes.
describe('the limit scope of an entitlement, as the mocks keep it', () => {
  const problem = async (response: Response) =>
    (await response.json()) as { code?: string };

  it('gives an entitlement of the number family one counter for each instance unless it says otherwise, and none to the others', async () => {
    install(
      entitlement('qa-requests', 'NUMBER'),
      entitlement('qa-credits', 'NUMBER_AI_CREDIT'),
      entitlement('qa-flag', 'BOOLEAN'),
      entitlement('qa-config', 'CONFIG'),
      entitlement('qa-sources', 'NUMBER', { limitScope: 'RESOURCE' }),
    );

    expect((await read('qa-requests')).limitScope).toBe('INSTANCE');
    expect((await read('qa-credits')).limitScope).toBe('INSTANCE');
    expect((await read('qa-flag')).limitScope).toBeUndefined();
    expect((await read('qa-config')).limitScope).toBeUndefined();
    expect((await read('qa-sources')).limitScope).toBe('RESOURCE');
  });

  it('makes an entitlement with the scope it is given, and one counter for each instance when it is given none', async () => {
    install();

    const perResource = await send('POST', '/entitlements', {
      aggregationMethod: 'SUM',
      limitScope: 'RESOURCE',
      name: 'Sources per competitor',
      type: 'NUMBER',
    });
    const plain = await send('POST', '/entitlements', {
      aggregationMethod: 'SUM',
      name: 'Requests',
      type: 'NUMBER',
    });

    expect(perResource.status).toBe(201);
    expect(((await perResource.json()) as Entitlement).limitScope).toBe('RESOURCE');
    expect(((await plain.json()) as Entitlement).limitScope).toBe('INSTANCE');
  });

  it('refuses a scope on a boolean or a config entitlement with a 400, and RESOURCE on an AI credit pool with a 422 of its own', async () => {
    install();

    for (const type of ['BOOLEAN', 'CONFIG']) {
      const refused = await send('POST', '/entitlements', {
        limitScope: 'INSTANCE',
        name: 'Flag',
        type,
      });

      expect(refused.status, type).toBe(400);
      expect(await problem(refused), type).toMatchObject({
        code: 'CreateEntitlement.InvalidLimitScope',
      });
    }
    const pool = await send('POST', '/entitlements', {
      aggregationMethod: 'SUM',
      limitScope: 'RESOURCE',
      name: 'Credits',
      type: 'NUMBER_AI_CREDIT',
    });
    expect(pool.status).toBe(422);
    expect(await problem(pool)).toMatchObject({
      code: 'CreateEntitlement.AiCreditPoolRequiresInstanceScope',
    });
    // INSTANCE is what a pool is, and is accepted.
    const instancePool = await send('POST', '/entitlements', {
      aggregationMethod: 'SUM',
      limitScope: 'INSTANCE',
      name: 'Credits',
      type: 'NUMBER_AI_CREDIT',
    });
    expect(instancePool.status).toBe(201);
  });

  it('never changes it: a PUT leaves it out or echoes it, and refuses another with a 400', async () => {
    install(entitlement('qa-sources', 'NUMBER', { limitScope: 'RESOURCE' }));
    const put = (body: Record<string, unknown>) =>
      send('PUT', '/entitlements/qa-sources', {
        aggregationMethod: 'SUM',
        name: 'Sources',
        type: 'NUMBER',
        ...body,
      });

    const echoed = await put({ limitScope: 'RESOURCE' });
    expect(echoed.status).toBe(200);
    // Left out, the stored one stands: a PUT replaces the entitlement, never what is immutable.
    const left = await put({ description: 'Edited' });
    expect(left.status).toBe(200);
    expect((await read('qa-sources')).limitScope).toBe('RESOURCE');

    const changed = await put({ limitScope: 'INSTANCE' });
    expect(changed.status).toBe(400);
    expect(await problem(changed)).toMatchObject({
      code: 'UpdateEntitlement.ImmutableLimitScope',
    });
    expect((await read('qa-sources')).limitScope).toBe('RESOURCE');
  });

  // A combined entitlement sums counters that apply to the whole instance, so it counts per
  // instance too, and neither the scope nor where the usage comes from changes afterwards.
  it('refuses RESOURCE on a combined entitlement with a 422 of its own, before its sources are read, and takes INSTANCE or none', async () => {
    install(
      entitlement('ai-credits', 'NUMBER'),
      entitlement('firecrawl-credits', 'NUMBER'),
    );
    const create = (body: Record<string, unknown>) =>
      send('POST', '/entitlements', {
        aggregationMethod: 'SUM',
        name: 'Credits',
        type: 'NUMBER',
        usageSource: 'COMBINED_USAGE',
        ...body,
      });
    const sources = [
      { entitlementSlug: 'ai-credits' },
      { entitlementSlug: 'firecrawl-credits' },
    ];

    for (const body of [{ sources }, {}, { sources: [{ entitlementSlug: 'ghost' }] }]) {
      const refused = await create({ ...body, limitScope: 'RESOURCE' });

      expect(refused.status).toBe(422);
      expect(await problem(refused)).toMatchObject({
        code: 'CreateEntitlement.CombinedLimitScopeMustBeInstance',
      });
    }
    expect((await create({ limitScope: 'INSTANCE', sources })).status).toBe(201);
    expect(
      ((await (await create({ name: 'Other credits', sources })).json()) as Entitlement)
        .limitScope,
    ).toBe('INSTANCE');
    // A number that is calculated may still count for each resource.
    expect(
      (
        await send('POST', '/entitlements', {
          aggregationMethod: 'SUM',
          limitScope: 'RESOURCE',
          name: 'Sources per competitor',
          type: 'NUMBER',
          usageSource: 'CALCULATED_USAGE',
        })
      ).status,
    ).toBe(201);
  });

  it('keeps a combined entitlement per instance, and a per-resource one calculated: a PUT changes neither', async () => {
    install(
      entitlement('ai-credits', 'NUMBER'),
      entitlement('firecrawl-credits', 'NUMBER'),
      entitlement('credits', 'NUMBER', {
        limitScope: 'INSTANCE',
        sources: [
          { entitlementSlug: 'ai-credits', weight: '1' },
          { entitlementSlug: 'firecrawl-credits', weight: '1' },
        ],
        usageSource: 'COMBINED_USAGE',
      }),
      entitlement('qa-sources', 'NUMBER', { limitScope: 'RESOURCE' }),
    );

    const toResource = await send('PUT', '/entitlements/credits', {
      aggregationMethod: 'SUM',
      limitScope: 'RESOURCE',
      name: 'Credits',
      sources: [
        { entitlementSlug: 'ai-credits' },
        { entitlementSlug: 'firecrawl-credits' },
      ],
      type: 'NUMBER',
      usageSource: 'COMBINED_USAGE',
    });
    expect(toResource.status).toBe(400);
    expect(await problem(toResource)).toMatchObject({
      code: 'UpdateEntitlement.ImmutableLimitScope',
    });
    expect((await read('credits')).limitScope).toBe('INSTANCE');

    const toCombined = await send('PUT', '/entitlements/qa-sources', {
      aggregationMethod: 'SUM',
      limitScope: 'RESOURCE',
      name: 'Sources',
      sources: [
        { entitlementSlug: 'ai-credits' },
        { entitlementSlug: 'firecrawl-credits' },
      ],
      type: 'NUMBER',
      usageSource: 'COMBINED_USAGE',
    });
    expect(toCombined.status).toBe(400);
    expect(await problem(toCombined)).toMatchObject({
      code: 'UpdateEntitlement.ImmutableUsageSource',
    });
    expect((await read('qa-sources')).usageSource).toBe('CALCULATED_USAGE');
  });

  it('refuses a scope on the update of a boolean entitlement, which has none to keep', async () => {
    install(entitlement('qa-flag', 'BOOLEAN'));

    const refused = await send('PUT', '/entitlements/qa-flag', {
      limitScope: 'INSTANCE',
      name: 'Flag',
      type: 'BOOLEAN',
    });

    expect(refused.status).toBe(400);
    expect(await problem(refused)).toMatchObject({
      code: 'UpdateEntitlement.InvalidLimitScope',
    });
  });
});

// A PUT that breaks two rules is refused with the first of them, in the order of the API's
// (`updateentitlement`): the endpoint's own, what is immutable (the usage source, the limit scope,
// a stored cadence), what the fields say of themselves, and last the sources, which are the one
// check that reads other entitlements. So a combined entitlement that names another scope is told
// that the scope cannot change, whatever sources it names with it.
describe('the order in which the mocks refuse a PUT', () => {
  const monthly = { resetAnchor: 'CALENDAR', resetPeriod: 'MONTH' } as const;
  const world = () =>
    install(
      entitlement('ai-credits', 'NUMBER'),
      entitlement('firecrawl-credits', 'NUMBER'),
      entitlement('sources-per-competitor', 'NUMBER', {
        limitScope: 'RESOURCE',
      }),
      entitlement('credits', 'NUMBER', {
        sources: [
          { entitlementSlug: 'ai-credits', weight: '0.6' },
          { entitlementSlug: 'firecrawl-credits', weight: '0.4' },
        ],
        usageSource: 'COMBINED_USAGE',
      }),
      entitlement('monthly-seats', 'NUMBER', monthly),
      entitlement('sso', 'BOOLEAN'),
    );
  const put = async (slug: string, body: Record<string, unknown>) => {
    const response = await send('PUT', `/entitlements/${slug}`, {
      aggregationMethod: 'SUM',
      name: slug,
      type: 'NUMBER',
      ...body,
    });
    const refused = response.ok
      ? undefined
      : ((await response.json()) as { code?: string });

    return { code: refused?.code, status: response.status };
  };
  const perResourceSources = [
    { entitlementSlug: 'ai-credits' },
    { entitlementSlug: 'sources-per-competitor' },
  ];

  it.each([
    [
      'ImmutableLimitScope',
      400,
      'SourceIsPerResource',
      'credits',
      {
        limitScope: 'RESOURCE',
        sources: perResourceSources,
        usageSource: 'COMBINED_USAGE',
      },
    ],
    [
      'ImmutableLimitScope',
      400,
      'CombinedWarningThreshold',
      'credits',
      {
        limitScope: 'RESOURCE',
        sources: [
          { entitlementSlug: 'ai-credits' },
          { entitlementSlug: 'firecrawl-credits' },
        ],
        usageSource: 'COMBINED_USAGE',
        warningThresholdPercent: 50,
      },
    ],
    [
      'ImmutableUsageSource',
      400,
      'SourceIsPerResource',
      'credits',
      { sources: perResourceSources, usageSource: 'CALCULATED_USAGE' },
    ],
    [
      'ImmutableResetPeriod',
      400,
      'SourcesNotAllowed',
      'monthly-seats',
      { sources: [{ entitlementSlug: 'ai-credits' }] },
    ],
    [
      'InvalidResetAnchor',
      422,
      'SourceWindowLocked',
      'firecrawl-credits',
      { resetAnchor: 'BILLING_PERIOD', resetPeriod: 'DAY' },
    ],
    [
      'InvalidEnforcementPolicyConfiguration',
      400,
      'InvalidResetAnchor',
      'sso',
      {
        aggregationMethod: undefined,
        resetAnchor: 'BILLING_PERIOD',
        resetPeriod: 'DAY',
        type: 'BOOLEAN',
        warningThresholdPercent: 10,
      },
    ],
  ])('answers %s (%i) and not %s', async (code, status, _later, slug, body) => {
    world();

    expect(await put(slug, body)).toEqual({
      code: `UpdateEntitlement.${code}`,
      status,
    });
  });

  it('keeps the sources and the scope of a combined entitlement that was refused for its scope', async () => {
    world();

    await put('credits', {
      limitScope: 'RESOURCE',
      sources: perResourceSources,
      usageSource: 'COMBINED_USAGE',
    });

    expect(await read('credits')).toMatchObject({
      limitScope: 'INSTANCE',
      sources: [
        { entitlementSlug: 'ai-credits', weight: '0.6' },
        { entitlementSlug: 'firecrawl-credits', weight: '0.4' },
      ],
    });
  });

  it('refuses a new slug before it looks for the entitlement, as the endpoint does', async () => {
    world();

    expect((await put('ghost', { slug: 'another' })).status).toBe(422);
    expect((await put('ghost', {})).status).toBe(404);
  });
});
