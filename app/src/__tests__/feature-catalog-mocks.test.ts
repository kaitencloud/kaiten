import { describe, expect, it, vi } from 'vite-plus/test';
import {
  changeFeatureStage,
  createFeature,
  listFeatureHistory,
  listFeatures,
} from '@/api-client';
import { createDevMockConfig } from '@/e2e/msw/dev-world';
import { createMockHandlers, undeclaredApiRequest } from '@/e2e/msw/handlers';
import type { E2EMswConfig } from '../../e2e/app/_support/contracts/msw-slots';
import { FeatureCatalogAppModel } from '../../e2e/app/_support/model/feature-catalog-app-model';
import { ReleaseManagementAppModel } from '../../e2e/app/_support/model/release-management-app-model';
import { sessionTokenWithScopes } from '../../e2e/app/_support/session-scopes';
import {
  createEmptyFeatureCatalogModel,
  createFeatureCatalogModel,
  createLongHistoryFeatureCatalogModel,
} from '../../e2e/app/feature-catalog/feature-catalog.scenarios';
import { createReleaseManagementReadModel } from '../../e2e/app/release-management/release-management.scenarios';
import { server } from './msw-server';

// What the mocks standing in for the Features answer on the wire: the statuses,
// the problem documents, the query as the generated client writes it, and what
// is saved after a call. The rules themselves are read in the other
// feature-catalog tests, off the model.

const API = 'http://api.test/api';

const send = (
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) =>
  fetch(`${API}${path}`, {
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...headers },
    method,
  });

/** The headers of a session whose token carries these scopes. */
const asSession = (scopes: string[]) => ({
  Authorization: `Bearer ${sessionTokenWithScopes(scopes)}`,
});

const json = async <T>(response: Response) => (await response.json()) as T;

type Problem = {
  code?: string;
  detail?: string;
  errors?: Array<{ location?: string; message?: string; value?: unknown }>;
  status?: number;
};

/** The mocks of a page that serves this model, and what they save. */
function install(
  model: FeatureCatalogAppModel,
  persist: (slot: keyof E2EMswConfig, state: unknown) => void = () => {},
) {
  server.use(
    ...createMockHandlers(
      { featureCatalog: model.serializeForMsw() },
      'off',
      persist,
      true,
    ),
    undeclaredApiRequest,
  );
}

describe('the Features, as the mocks serve them', () => {
  it('answers each operation with the status and the body of the API', async () => {
    install(createEmptyFeatureCatalogModel());

    const created = await send('POST', '/features', {
      name: 'CSV export',
      slug: 'csv-export',
      tags: ['b', 'a'],
    });
    const read = await send('GET', '/features/csv-export');
    const replaced = await send('PUT', '/features/csv-export', {
      name: 'CSV exports',
      slug: 'csv-export',
    });
    const moved = await send('POST', '/features/csv-export/change-stage', {
      stage: 'GA',
    });
    const history = await send('GET', '/features/csv-export/history');
    const listed = await send('GET', '/features');
    const deleted = await send('DELETE', '/features/csv-export');

    expect(created.status).toBe(201);
    expect(await json(created)).toMatchObject({
      deletable: true,
      slug: 'csv-export',
      stage: 'PLANNED',
      tags: ['a', 'b'],
    });
    expect(read.status).toBe(200);
    expect(replaced.status).toBe(200);
    expect(await json(replaced)).toMatchObject({ name: 'CSV exports', tags: [] });
    expect(moved.status).toBe(200);
    expect(await json(moved)).toMatchObject({
      feature: { deletable: false, stage: 'GA' },
      warnings: [{ code: 'GA_WITHOUT_CARRIER' }],
    });
    expect(history.status).toBe(200);
    expect((await json<{ items: unknown[] }>(history)).items).toHaveLength(2);
    expect(listed.status).toBe(200);
    expect(await json(listed)).toMatchObject({ hasMore: false, items: [{ slug: 'csv-export' }] });
    // Refused, since it left PLANNED.
    expect(deleted.status).toBe(409);
  });

  it('deletes with 204 and no body, and the Feature is gone', async () => {
    install(createFeatureCatalogModel());

    const deleted = await send('DELETE', '/features/saved-views');
    const gone = await send('GET', '/features/saved-views');

    expect(deleted.status).toBe(204);
    expect(await deleted.text()).toBe('');
    expect(gone.status).toBe(404);
  });

  it('refuses with a problem document: its status, its code, its detail and where each member at fault is', async () => {
    install(createFeatureCatalogModel());

    const conflict = await send('POST', '/features', {
      name: 'CSV export',
      slug: 'csv-export',
    });
    const invalid = await send('POST', '/features', { name: '', slug: 'a' });
    const missing = await send('GET', '/features/ghost');
    const cursor = await send('GET', '/features?cursor=%21%21');

    expect(conflict.status).toBe(409);
    expect(conflict.headers.get('Content-Type')).toContain('application/problem+json');
    expect(await json<Problem>(conflict)).toMatchObject({
      code: 'CreateFeature.SlugConflict',
      detail: 'a Feature with slug "csv-export" already exists',
      status: 409,
    });
    expect(invalid.status).toBe(422);
    expect(await json<Problem>(invalid)).toMatchObject({
      code: 'UNPROCESSABLE',
      detail: 'validation failed',
      errors: [
        { location: 'body.name', message: 'expected length >= 1', value: '' },
        { location: 'body.slug', message: 'expected length >= 2', value: 'a' },
        { location: 'body.slug' },
      ],
      status: 422,
    });
    expect(missing.status).toBe(404);
    expect((await json<Problem>(missing)).code).toBe('GetFeature.NotFound');
    expect(cursor.status).toBe(400);
    expect((await json<Problem>(cursor)).code).toBe('ListFeatures.InvalidCursor');
  });

  it('reads the query as the generated client writes it: a parameter repeated for each value', async () => {
    install(createFeatureCatalogModel());

    const stages = await listFeatures({
      query: { stage: ['GA', 'DEPRECATED'] },
    });
    const tags = await listFeatures({ query: { tag: ['export', 'reporting'] } });
    const paged = await listFeatures({ query: { limit: 3 } });
    const next = await listFeatures({
      query: { cursor: paged.data?.nextCursor, limit: 3 },
    });

    expect(stages.data?.items.map(({ slug }) => slug)).toEqual([
      'csv-export',
      'audit-log',
      'legacy-xml-export',
    ]);
    expect(tags.data?.items.map(({ slug }) => slug)).toEqual(['csv-export']);
    expect(paged.data?.items.map(({ slug }) => slug)).toEqual([
      'scheduled-reports',
      'saved-views',
      'dashboard-widgets',
    ]);
    expect(paged.data?.hasMore).toBe(true);
    expect(next.data?.items.map(({ slug }) => slug)).toEqual([
      'ai-summaries',
      'csv-export',
      'dark-mode',
    ]);
  });

  it('serves what the generated client sends for a change of stage and a creation, answers it with the types of the contract', async () => {
    install(createFeatureCatalogModel());

    const created = await createFeature({
      body: { name: 'Webhooks', slug: 'webhooks', stage: 'ALPHA' },
    });
    const moved = await changeFeatureStage({
      body: { note: 'Opened.', releaseSlug: 'release-1-4-0', stage: 'BETA' },
      path: { featureSlug: 'webhooks' },
    });
    const refused = await changeFeatureStage({
      body: { stage: 'BETA' },
      path: { featureSlug: 'webhooks' },
    });

    expect(created.data?.stage).toBe('ALPHA');
    expect(moved.data).toMatchObject({
      feature: { stage: 'BETA' },
      warnings: [],
    });
    expect(refused.error).toMatchObject({
      code: 'ChangeFeatureStage.AlreadyInStage',
    });
  });

  it('pages the history of a Feature with the cursor it gives', async () => {
    install(createLongHistoryFeatureCatalogModel());
    const path = { featureSlug: 'report-builder' };

    const first = await listFeatureHistory({ path, query: { limit: 100 } });
    const second = await listFeatureHistory({
      path,
      query: { cursor: first.data?.nextCursor, limit: 100 },
    });

    expect(first.data?.items).toHaveLength(100);
    expect(first.data?.hasMore).toBe(true);
    expect(second.data?.items).toHaveLength(25);
    expect(second.data?.hasMore).toBe(false);
    expect(second.data).not.toHaveProperty('nextCursor');
  });

  it('refuses a call it was armed to refuse, as a problem document, once', async () => {
    const model = createFeatureCatalogModel();
    model.setNextProblem('updateFeature', {
      code: 'UpdateFeature.ImmutableSlug',
      detail: 'a Feature\'s slug is immutable',
      status: 422,
    });
    model.setNextError('listFeatures', 500);
    install(model);

    const failed = await send('GET', '/features');
    const refused = await send('PUT', '/features/csv-export', {
      name: 'CSV export',
      slug: 'csv-export',
    });
    const again = await send('GET', '/features');

    expect(failed.status).toBe(500);
    expect(refused.status).toBe(422);
    expect(await json<Problem>(refused)).toMatchObject({
      code: 'UpdateFeature.ImmutableSlug',
    });
    expect(again.status).toBe(200);
  });

  it('serves nothing it was not given: a page that installs another slot has no Features', async () => {
    server.use(
      ...createMockHandlers({}, 'off', undefined, true),
      undeclaredApiRequest,
    );
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(send('GET', '/features')).rejects.toThrow();
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('Unhandled API request: GET'),
    );
    error.mockRestore();
  });
});

describe('the scopes the mocks ask for, as the API does', () => {
  const create = { name: 'Webhooks', slug: 'webhooks' };

  it('serves a token that holds the scope, and a token or none that says nothing of its scopes', async () => {
    install(createFeatureCatalogModel());

    expect((await send('GET', '/features')).status).toBe(200);
    expect(
      (await send('GET', '/features', undefined, asSession(['read:features'])))
        .status,
    ).toBe(200);
    // Write covers read, and write:* and read:* cover what they do.
    expect(
      (await send('GET', '/features', undefined, asSession(['write:features'])))
        .status,
    ).toBe(200);
    expect(
      (await send('GET', '/features', undefined, asSession(['read:*']))).status,
    ).toBe(200);
    expect(
      (await send('POST', '/features', create, asSession(['write:*']))).status,
    ).toBe(201);
    expect(
      (
        await send('POST', '/features', create, {
          Authorization: 'Bearer not-a-jwt',
        })
      ).status,
    ).toBe(409);
  });

  it('refuses a token that says it does not hold it, with the code and the words of the API', async () => {
    install(createFeatureCatalogModel());

    const reader = asSession(['read:features']);
    const other = asSession(['read:billing', 'write:customers']);
    const refusals = await Promise.all([
      send('POST', '/features', create, reader),
      send('PUT', '/features/csv-export', create, reader),
      send('DELETE', '/features/saved-views', undefined, reader),
      send('POST', '/features/csv-export/change-stage', { stage: 'ALPHA' }, reader),
      send('GET', '/features', undefined, other),
      send('GET', '/features/csv-export', undefined, other),
      send('GET', '/features/csv-export/history', undefined, other),
    ]);

    expect(refusals.map(({ status }) => status)).toEqual(Array(7).fill(403));
    expect(await json<Problem>(refusals[0]!)).toMatchObject({
      code: 'Auth.MissingScope',
      detail: 'missing required scope: write:features',
    });
    expect((await json<Problem>(refusals[4]!)).detail).toBe(
      'missing required scope: read:features',
    );
    // Nothing was written.
    expect((await send('GET', '/features/saved-views')).status).toBe(200);
  });

  it('reads the request before it asks: an invalid body or query is a 422 whatever the token holds', async () => {
    install(createFeatureCatalogModel());

    const reader = asSession(['read:features']);
    const other = asSession(['read:billing']);
    const refusals = await Promise.all([
      send('POST', '/features', { name: '' }, reader),
      send('PUT', '/features/csv-export', { name: '' }, reader),
      send('POST', '/features/csv-export/change-stage', { stage: 'LIVE' }, reader),
      send('GET', '/features?limit=0', undefined, other),
      send('GET', '/features/csv-export/history?limit=0', undefined, other),
    ]);

    expect(refusals.map(({ status }) => status)).toEqual(Array(5).fill(422));
    expect(
      (await json<Problem>(refusals[0]!)).errors?.map(({ location }) => location),
    ).toContain('body.name');
    expect((await json<Problem>(refusals[3]!)).errors?.[0]?.location).toBe(
      'query.limit',
    );
  });

  it('asks before what the operation decides: a 404, a 409, a cursor and an armed refusal come after', async () => {
    const model = createFeatureCatalogModel();
    model.setNextError('createFeature', 500);
    install(model);

    const reader = asSession(['read:features']);
    const other = asSession(['read:billing']);
    const refusals = await Promise.all([
      send('POST', '/features', create, reader),
      send('POST', '/features/missing/change-stage', { stage: 'GA' }, reader),
      send('POST', '/features/csv-export/change-stage', { stage: 'GA' }, reader),
      send('POST', '/features/csv-export/change-stage', { note: ' ', stage: 'ALPHA' }, reader),
      send('PUT', '/features/missing', create, reader),
      send('GET', '/features/missing', undefined, other),
      send('GET', '/features?cursor=!!', undefined, other),
      send('GET', '/features/csv-export/history?cursor=!!', undefined, other),
    ]);
    const armed = await send('POST', '/features', create);

    expect(refusals.map(({ status }) => status)).toEqual(Array(8).fill(403));
    expect(armed.status).toBe(500);
  });
});

describe('the Releases, when the page serves them too', () => {
  const installBoth = (releases: ReleaseManagementAppModel) =>
    server.use(
      ...createMockHandlers(
        {
          featureCatalog: createFeatureCatalogModel().serializeForMsw(),
          releaseManagement: releases.serializeForMsw(),
        },
        'off',
        () => {},
        true,
      ),
      undeclaredApiRequest,
    );
  const moveTo = (stage: string, releaseSlug: string) =>
    send('POST', '/features/saved-views/change-stage', { releaseSlug, stage });

  it('lets a change of stage name a Release created there, and no longer one deleted there', async () => {
    installBoth(createReleaseManagementReadModel());

    const before = await moveTo('ALPHA', 'release-2-0-0');
    const created = await send('POST', '/releases', {
      slug: 'release-2-0-0',
      version: 'v2.0.0',
    });
    const named = await moveTo('ALPHA', 'release-2-0-0');
    const deleted = await send('DELETE', '/releases/release-2-0-0');
    const gone = await moveTo('BETA', 'release-2-0-0');
    const history = await json<{
      items: Array<{ stage?: { release?: { id: string | null } } }>;
    }>(await send('GET', '/features/saved-views/history'));

    expect(before.status).toBe(404);
    expect(created.status).toBe(201);
    expect(named.status).toBe(200);
    expect(deleted.status).toBe(204);
    expect(gone.status).toBe(404);
    expect(await json<Problem>(gone)).toMatchObject({
      code: 'ChangeFeatureStage.ReleaseNotFound',
    });
    // The entry keeps the Release's slug and version and loses its id.
    expect(history.items[0]?.stage?.release).toEqual({
      id: null,
      slug: 'release-2-0-0',
      version: 'v2.0.0',
    });
  });

  it('knows the Releases of the model that serves them, not its own copy', async () => {
    installBoth(new ReleaseManagementAppModel());

    const refused = await moveTo('ALPHA', 'release-1-4-0');

    expect(refused.status).toBe(404);
  });

  it('knows its own Releases when no other model serves them', async () => {
    install(createFeatureCatalogModel());

    expect((await moveTo('ALPHA', 'release-1-4-0')).status).toBe(200);
  });
});

describe('what the mocks save', () => {
  it('saves the slot after a write, and a reload serves what was written', async () => {
    const saved: Array<[keyof E2EMswConfig, unknown]> = [];
    install(createEmptyFeatureCatalogModel(), (slot, state) =>
      saved.push([slot, state]),
    );

    await send('POST', '/features', { name: 'CSV export', slug: 'csv-export' });
    await send('POST', '/features/csv-export/change-stage', { stage: 'ALPHA' });

    expect(saved.map(([slot]) => slot)).toEqual([
      'featureCatalog',
      'featureCatalog',
    ]);
    const reloaded = FeatureCatalogAppModel.fromSerialized(
      saved.at(-1)?.[1] as never,
    );
    expect(reloaded.getFeature('csv-export')).toMatchObject({ stage: 'ALPHA' });
    expect(reloaded.snapshot().history['csv-export']).toHaveLength(2);
  });

  it('saves nothing for a read, unless a refusal was armed that the read has just met', async () => {
    const saved: unknown[] = [];
    const model = createFeatureCatalogModel();
    model.setNextError('getFeature', 503);
    model.setNextProblem('listFeatureHistory', {
      after: 1,
      code: 'UNAVAILABLE',
      detail: 'down',
      status: 503,
    });
    install(model, (_, state) => saved.push(state));

    await send('GET', '/features');
    expect(saved).toHaveLength(0);

    // The refusal met is not to be met again after a reload.
    await send('GET', '/features/csv-export');
    expect(saved).toHaveLength(1);
    // A call that goes through before the one refused moves the countdown.
    await send('GET', '/features/csv-export/history');
    expect(saved).toHaveLength(2);
    expect((await send('GET', '/features/csv-export/history')).status).toBe(503);
    expect(saved).toHaveLength(3);
  });

  it('saves the state of the model, which comes back as it was after a refusal', async () => {
    const saved: unknown[] = [];
    install(createFeatureCatalogModel(), (_, state) => saved.push(state));

    const refused = await send('DELETE', '/features/csv-export');

    expect(refused.status).toBe(409);
    expect(
      FeatureCatalogAppModel.fromSerialized(saved.at(-1) as never).getFeature(
        'csv-export',
      ).stage,
    ).toBe('GA');
  });
});

describe('the Features of the dev world', () => {
  it('are served by the mocks of dev:mock, with the history they were told with', async () => {
    server.use(
      ...createMockHandlers(createDevMockConfig(), 'off', undefined, true),
      undeclaredApiRequest,
    );

    const list = await json<{ hasMore: boolean; items: Array<{ slug: string }> }>(
      await send('GET', '/features'),
    );
    const history = await json<{ items: Array<{ kind: string }> }>(
      await send('GET', '/features/trial-extension/history'),
    );

    expect(list.hasMore).toBe(false);
    expect(list.items).toHaveLength(12);
    // Newest first: archived, then the Release deleted while named and named, then its stages.
    expect(history.items.map(({ kind }) => kind)).toEqual([
      'STAGE',
      'CARRIED',
      'CARRIED',
      'STAGE',
      'STAGE',
      'STAGE',
    ]);
  });
});
