import { describe, expect, it } from 'vite-plus/test';
import { createDevMockConfig } from '@/e2e/msw/dev-world';
import { createMockHandlers, undeclaredApiRequest } from '@/e2e/msw/handlers';
import type { E2EMswConfig } from '../../e2e/app/_support/contracts/msw-slots';
import { ReleaseManagementAppModel } from '../../e2e/app/_support/model/release-management-app-model';
import { sessionTokenWithScopes } from '../../e2e/app/_support/session-scopes';
import { createFeatureLinksCatalogModel } from '../../e2e/app/feature-catalog/feature-catalog.scenarios';
import {
  createReleaseManagementReadModel,
  createStagedReleaseModel,
  createSupersededReleaseModel,
} from '../../e2e/app/release-management/release-management.scenarios';
import { server } from './msw-server';

// What the mocks standing in for the Releases named as carrying a Feature answer on the wire: the
// statuses, the problem documents (each held to a code of the API by the checks of the unit tests),
// the scopes, what is saved, and what the deletion of a Release does on a page that serves the
// Releases beside the Features.

const API = 'http://api.test/api';

const send = (
  method: string,
  path: string,
  body?: string,
  headers: Record<string, string> = {},
) =>
  fetch(`${API}${path}`, {
    body,
    headers: { 'Content-Type': 'application/json', ...headers },
    method,
  });

const asSession = (scopes: string[]) => ({
  Authorization: `Bearer ${sessionTokenWithScopes(scopes)}`,
});
const json = async <T>(response: Response) => (await response.json()) as T;

type Problem = { code?: string; detail?: string };
type Release = { id: string | null; slug: string; version: string };
type Link = { endedAs: string | null; id: string; release: Release };

function install(
  config: E2EMswConfig,
  persist: (slot: keyof E2EMswConfig, state: unknown) => void = () => {},
) {
  server.use(
    ...createMockHandlers(config, 'off', persist, true),
    undeclaredApiRequest,
  );
}

const withFeatures = () => ({
  featureCatalog: createFeatureLinksCatalogModel().serializeForMsw(),
});
const withReleases = () => ({
  ...withFeatures(),
  releaseManagement: createSupersededReleaseModel().serializeForMsw(),
});

const linksOf = async (feature: string, includeEnded = false) =>
  json<Link[]>(
    await send(
      'GET',
      `/features/${feature}/releases${includeEnded ? '?includeEnded=true' : ''}`,
    ),
  );
const described = (links: Link[]) =>
  links.map(({ endedAs, release }) => [release.version, endedAs]);

describe('the Releases named for a Feature, as the mocks serve them', () => {
  it('names one, answers the same again, lists it and withdraws it with 204', async () => {
    install(withFeatures());

    const made = await send('PUT', '/features/csv-export/releases/release-1-4-0');
    const again = await send('PUT', '/features/csv-export/releases/release-1-4-0');
    const link = await json<Link>(made);

    expect([made.status, again.status]).toEqual([200, 200]);
    expect(link.release).toEqual({
      id: 'release-1-4-0',
      slug: 'release-1-4-0',
      version: 'v1.4.0',
    });
    expect(await json<Link>(again)).toEqual(link);
    expect(await linksOf('csv-export')).toEqual([link]);

    const withdrawn = await send('DELETE', '/features/csv-export/releases/release-1-4-0');

    expect(withdrawn.status).toBe(204);
    expect(await withdrawn.text()).toBe('');
    expect(await linksOf('csv-export')).toEqual([]);
    expect(described(await linksOf('csv-export', true))).toEqual([['v1.4.0', 'UNLINKED']]);
  });

  it('serves the CARRIED entries of the history with what they are about', async () => {
    install(withFeatures());

    await send('PUT', '/features/csv-export/releases/release-1-4-0');
    const history = await json<{ items: Array<{ carried?: unknown; kind: string }> }>(
      await send('GET', '/features/csv-export/history'),
    );

    expect(history.items[0]).toMatchObject({
      carried: { action: 'LINKED', release: { version: 'v1.4.0' } },
      kind: 'CARRIED',
    });
  });

  it('holds the Releases of the links world: two live, one withdrawn and one deleted', async () => {
    install(withFeatures());

    expect(described(await linksOf('bulk-import', true))).toEqual([
      ['v1.6.0', null],
      ['v1.4.0', null],
      ['v1.3.0', 'UNLINKED'],
      ['v1.2.0', 'DELETED'],
    ]);
  });

  it.each([
    ['PUT', '/features/ghost/releases/release-1-4-0', 404, 'LinkFeatureToRelease.NotFound'],
    ['PUT', '/features/ghost/releases/ghost', 404, 'LinkFeatureToRelease.NotFound'],
    ['PUT', '/features/csv-export/releases/ghost', 404, 'LinkFeatureToRelease.ReleaseNotFound'],
    ['DELETE', '/features/ghost/releases/release-1-4-0', 404, 'UnlinkFeatureFromRelease.NotFound'],
    ['DELETE', '/features/csv-export/releases/ghost', 404, 'UnlinkFeatureFromRelease.ReleaseNotFound'],
    ['DELETE', '/features/csv-export/releases/release-1-4-0', 404, 'UnlinkFeatureFromRelease.NotLinked'],
    ['GET', '/features/ghost/releases', 404, 'ListFeatureLinkedReleases.NotFound'],
    ['GET', '/features/csv-export/releases?includeEnded=maybe', 422, 'UNPROCESSABLE'],
  ])('refuses %s %s with its status and its code', async (method, path, status, code) => {
    install(withFeatures());

    const response = await send(method, path);

    expect(response.status).toBe(status);
    expect(response.headers.get('Content-Type')).toContain('application/problem+json');
    expect((await json<Problem>(response)).code).toBe(code);
  });

  it('lets a session that may write name and withdraw, and a reader read only', async () => {
    install(withFeatures());
    const writer = asSession(['write:features']);
    const reader = asSession(['read:features']);
    const path = '/features/csv-export/releases/release-1-4-0';

    const refused = await send('PUT', path, undefined, reader);
    const made = await send('PUT', path, undefined, writer);
    const read = await send('GET', '/features/csv-export/releases', undefined, reader);
    const kept = await send('DELETE', path, undefined, reader);
    const withdrawn = await send('DELETE', path, undefined, writer);

    expect([refused.status, made.status, read.status, kept.status, withdrawn.status]).toEqual(
      [403, 200, 200, 403, 204],
    );
    expect(await json<Problem>(refused)).toMatchObject({ code: 'Auth.MissingScope' });
    const unreadable = await send('GET', '/features/csv-export/releases', undefined, asSession(['read:releases']));
    expect(unreadable.status).toBe(403);
    expect(await json<Problem>(unreadable)).toMatchObject({ code: 'Auth.MissingScope' });
  });

  it.each([
    ['linkFeatureToRelease', 'PUT', '/features/csv-export/releases/release-1-4-0', 'LinkFeatureToRelease.ReleaseNotFound', 200],
    ['unlinkFeatureFromRelease', 'DELETE', '/features/bulk-import/releases/release-1-4-0', 'UnlinkFeatureFromRelease.NotLinked', 204],
    ['listFeatureLinkedReleases', 'GET', '/features/bulk-import/releases', 'ListFeatureLinkedReleases.NotFound', 200],
  ] as const)('answers the refusal armed on %s, once', async (operation, method, path, code, status) => {
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem(operation, { code, detail: 'Armed.', status: 404 });
    install({ featureCatalog: model.serializeForMsw() });

    const refused = await send(method, path);
    const next = await send(method, path);

    expect(refused.status).toBe(404);
    expect(await json<Problem>(refused)).toMatchObject({ code, detail: 'Armed.' });
    expect(next.status).toBe(status);
  });

  it('saves the slot after a link, a pair already recorded and a withdrawal, not after a read', async () => {
    const saved: unknown[] = [];
    install(withFeatures(), (_slot, state) => saved.push(state));
    const path = '/features/csv-export/releases/release-1-4-0';
    await linksOf('csv-export');
    expect(saved).toHaveLength(0);

    await send('PUT', path);
    await send('PUT', path);
    await send('DELETE', path);

    expect(saved).toHaveLength(3);
    server.resetHandlers();
    install({ featureCatalog: saved.at(-1) as E2EMswConfig['featureCatalog'] });
    expect(described(await linksOf('csv-export', true))).toEqual([['v1.4.0', 'UNLINKED']]);
  });
});

describe('a reload of a page that serves the Releases', () => {
  const installSaving = (config: E2EMswConfig) => {
    const slots: E2EMswConfig = { ...config };
    install(config, (slot, state) => Object.assign(slots, { [slot]: state }));

    return () => {
      server.resetHandlers();
      install(slots);
    };
  };
  const create = (slug: string, version: string) => send('POST', '/releases', JSON.stringify({ slug, version }));

  it('serves a Release created there and then named, by a link or a change of stage', async () => {
    const reload = installSaving(withReleases());
    await create('release-2-0-0', 'v2.0.0');
    await send('PUT', '/features/csv-export/releases/release-2-0-0');
    await send('DELETE', '/releases/release-1-6-0');
    await create('release-1-6-0', 'v1.6.0');
    await send('PUT', '/features/bulk-import/releases/release-1-6-0');
    await create('release-2-1-0', 'v2.1.0');
    await send('POST', '/features/csv-export/change-stage', '{"stage":"DEPRECATED","releaseSlug":"release-2-1-0"}');
    const named = [await linksOf('csv-export'), await linksOf('bulk-import', true)];

    reload();

    expect([await linksOf('csv-export'), await linksOf('bulk-import', true)]).toEqual(named);
    expect(described(named[0] ?? [])).toEqual([['v2.0.0', null]]);
    expect(described(named[1] ?? [])).toEqual([
      ['v1.6.0', null],
      ['v1.4.0', null],
      ['v1.6.0', 'DELETED'],
      ['v1.3.0', 'UNLINKED'],
      ['v1.2.0', 'DELETED'],
    ]);
    const history = await json<{ items: Array<{ stage?: { release?: Release } }> }>(
      await send('GET', '/features/csv-export/history'),
    );
    expect(history.items[0]?.stage?.release).toMatchObject({ version: 'v2.1.0' });
  });

  it('loads when a slug of the Features is another Release for the page, which no entry names', async () => {
    // These Releases have no v1.3.0: the page can declare one under the slug the Features' world holds.
    const reload = installSaving({
      ...withFeatures(),
      releaseManagement: createReleaseManagementReadModel().serializeForMsw(),
    });
    expect((await create('release-1-3-0', 'v1.3.0')).status).toBe(201);
    await send('POST', '/features/csv-export/change-stage', '{"stage":"DEPRECATED"}');

    reload();

    expect((await send('GET', '/features/csv-export')).status).toBe(200);
  });

  it.each([
    {
      how: 'a link',
      listed: [['v1.3.0', null]],
      name: () => send('PUT', '/features/csv-export/releases/release-1-3-0'),
      newest: { carried: { action: 'LINKED', release: { slug: 'release-1-3-0' } } },
    },
    {
      how: 'a change of stage',
      listed: [],
      name: () => send('POST', '/features/csv-export/change-stage', '{"stage":"DEPRECATED","releaseSlug":"release-1-3-0"}'),
      newest: { stage: { release: { slug: 'release-1-3-0' } } },
    },
  ])('loads when that other Release is then named by $how, and serves the same', async ({ listed, name, newest }) => {
    const reload = installSaving({
      ...withFeatures(),
      releaseManagement: createReleaseManagementReadModel().serializeForMsw(),
    });
    await create('release-1-3-0', 'v1.3.0');
    expect((await name()).status).toBe(200);
    const served = async () => ({
      history: await json<{ items: unknown[] }>(await send('GET', '/features/csv-export/history')),
      links: await linksOf('csv-export'),
    });
    const before = await served();
    expect(described(before.links)).toEqual(listed);
    expect(before.history.items[0]).toMatchObject(newest);

    reload();

    expect(await served()).toEqual(before);
  });
});

describe('the deletion of a Release, on a page that serves the Releases', () => {
  it('ends the entries that name one never deployed, records it and saves the Features', async () => {
    const saved: string[] = [];
    install(withReleases(), (slot) => saved.push(slot));

    const response = await send('DELETE', '/releases/release-1-6-0');
    const links = await linksOf('bulk-import', true);
    const history = await json<{ items: Array<{ carried?: unknown }> }>(
      await send('GET', '/features/bulk-import/history'),
    );

    expect(response.status).toBe(204);
    expect(saved).toContain('featureCatalog');
    expect(described(links)).toEqual([
      ['v1.4.0', null],
      ['v1.6.0', 'DELETED'],
      ['v1.3.0', 'UNLINKED'],
      ['v1.2.0', 'DELETED'],
    ]);
    expect(links[1]?.release).toEqual({ id: null, slug: 'release-1-6-0', version: 'v1.6.0' });
    expect(history.items[0]?.carried).toEqual({
      action: 'DELETED',
      release: { id: null, slug: 'release-1-6-0', version: 'v1.6.0' },
    });
  });

  it('refuses a deployed one, and leaves the entries that name it as they were', async () => {
    const saved: string[] = [];
    install(withReleases(), (slot) => saved.push(slot));
    const before = await linksOf('bulk-import', true);

    const response = await send('DELETE', '/releases/release-1-4-0');

    expect(response.status).toBe(409);
    expect(await json<Problem>(response)).toMatchObject({
      code: 'DeleteRelease.InUseConflict',
      detail:
        'Release with slug "release-1-4-0" is still deployed or referenced by another release and cannot be deleted',
    });
    expect(await linksOf('bulk-import', true)).toEqual(before);
    expect((await send('GET', '/releases/release-1-4-0')).status).toBe(200);
    expect(saved).toEqual([]);
  });

  it('refuses one that only ran before, which the log keeps', async () => {
    install(withReleases());

    expect((await send('DELETE', '/releases/release-1-3-0')).status).toBe(409);
  });

  it('answers one it does not have with its own code', async () => {
    install(withReleases());

    const response = await send('DELETE', '/releases/ghost');

    expect(response.status).toBe(404);
    expect(await json<Problem>(response)).toMatchObject({ code: 'DeleteRelease.NotFound' });
  });

  it('gives a Release declared again under the same slug no entry of the old one', async () => {
    install(withReleases());

    await send('DELETE', '/releases/release-1-6-0');
    await send('POST', '/releases', JSON.stringify({ slug: 'release-1-6-0', version: 'v1.6.0' }));
    const withdrawn = await send('DELETE', '/features/bulk-import/releases/release-1-6-0');
    const made = await send('PUT', '/features/bulk-import/releases/release-1-6-0');

    expect(await json<Problem>(withdrawn)).toMatchObject({
      code: 'UnlinkFeatureFromRelease.NotLinked',
    });
    expect((await json<Link>(made)).release.id).not.toBe('release-1-6-0');
    expect(described(await linksOf('bulk-import', true))).toEqual([
      ['v1.6.0', null],
      ['v1.4.0', null],
      ['v1.6.0', 'DELETED'],
      ['v1.3.0', 'UNLINKED'],
      ['v1.2.0', 'DELETED'],
    ]);
  });
});

describe('the list of the Releases, as the mocks serve it', () => {
  const release = (id: string, createdAt: string) => ({
    components: [],
    createdAt,
    createdBy: { id: 'user-e2e', name: 'E2E Tester' },
    id,
    slug: id,
    version: id,
  });

  // The order of the API: the picker of a link says that the newest release comes first.
  it('answers the newest first, by creation date and then by id, whatever order the seed has', async () => {
    const model = new ReleaseManagementAppModel({
      releases: [
        release('release-a', '2026-02-01T09:00:00.000Z'),
        release('release-c', '2026-03-01T09:00:00.000Z'),
        release('release-b', '2026-02-01T09:00:00.000Z'),
      ],
    });
    model.createRelease({ slug: 'release-d', version: 'release-d' });
    install({ releaseManagement: model.serializeForMsw() });

    const page = await json<{ items: Release[] }>(
      await send('GET', '/releases'),
    );

    expect(page.items.map(({ slug }) => slug)).toEqual([
      'release-d',
      'release-c',
      'release-b',
      'release-a',
    ]);
  });
});

describe('the Features that name a Release, as the mocks serve them', () => {
  const withZones = () => ({
    ...withFeatures(),
    releaseManagement: createStagedReleaseModel().serializeForMsw(),
  });
  const slugsOf = async (query: string, headers?: Record<string, string>) =>
    (
      await json<{ items: Array<{ slug: string }> }>(
        await send('GET', `/features${query}`, undefined, headers),
      )
    ).items.map(({ slug }) => slug);
  const archive = async (scopes: string[]) =>
    json<{ warnings: Array<Record<string, unknown>> }>(
      await send(
        'POST',
        '/features/bulk-import/change-stage',
        '{"stage":"ARCHIVED"}',
        asSession(scopes),
      ),
    );

  it('narrows the list by the Release the request names, for a session that reads Features alone', async () => {
    install(withFeatures());

    expect(
      await slugsOf('?release=release-1-4-0', asSession(['read:features'])),
    ).toEqual(['dashboard-widgets', 'bulk-import']);
    expect(await slugsOf('?release=release-1-6-0')).toEqual(['bulk-import']);
    expect(await slugsOf('?release=release-1-3-0')).toEqual([]);
    expect(await slugsOf('?release=ghost')).toEqual([]);
    expect(await slugsOf('?release=')).toHaveLength(14);
    expect((await send('GET', '/features?release=A')).status).toBe(422);
  });

  it('counts the zones of an archive, and serves their names to a session that may read them', async () => {
    install(withZones());

    const { warnings } = await archive([
      'write:features',
      'read:deployment_zones',
    ]);

    expect(warnings).toEqual([
      {
        code: 'ARCHIVED_WITH_CARRYING_ZONES',
        message:
          '2 deployment zones currently run a Release linked to this Feature.',
        zoneCount: 2,
        zones: [
          { name: 'Production EU', slug: 'production-eu' },
          { name: 'Production US', slug: 'production-us' },
        ],
      },
    ]);
  });

  it.each([
    [['write:features'], false],
    [['write:features', 'write:deployment_zones'], true],
  ])('serves a session of %j the count, and the names only if it may read zones', async (scopes, names) => {
    install(withZones());

    const [warning] = (await archive(scopes)).warnings;

    expect(warning).toMatchObject({ zoneCount: 2 });
    expect(Object.hasOwn(warning ?? {}, 'zones')).toBe(names);
  });

  it('answers a page of a Release that has no model of the Features with none, and declares no other read of them', async () => {
    install({
      releaseManagement: createStagedReleaseModel().serializeForMsw(),
    });

    expect(await slugsOf('?release=release-1-4-0')).toEqual([]);
    await expect(send('GET', '/features')).rejects.toThrow();
  });
});

describe('the Releases of the Features of the dev world', () => {
  it('warns of the zones that run one of them, on an archive', async () => {
    install(createDevMockConfig());

    const { warnings } = await json<{ warnings: unknown[] }>(
      await send(
        'POST',
        '/features/advanced-analytics/change-stage',
        '{"stage":"ARCHIVED"}',
      ),
    );

    expect(warnings).toContainEqual(
      expect.objectContaining({
        code: 'ARCHIVED_WITH_CARRYING_ZONES',
        zones: [
          { name: 'Production EU', slug: 'production-eu' },
          { name: 'Production US', slug: 'production-us' },
        ],
      }),
    );
  });

  it('are served by the mocks of dev:mock: live ones, one withdrawn and one deleted', async () => {
    install(createDevMockConfig());

    expect(described(await linksOf('advanced-analytics'))).toEqual([
      ['v1.4.0', null],
      ['v1.3.0', null],
    ]);
    expect(described(await linksOf('report-exports', true))).toEqual([
      ['v1.5.0-rc1', null],
      ['v1.4.0', 'UNLINKED'],
    ]);
    expect(described(await linksOf('trial-extension', true))).toEqual([['v1.2.0', 'DELETED']]);
  });
});
