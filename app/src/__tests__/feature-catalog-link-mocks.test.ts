import { describe, expect, it, vi } from 'vite-plus/test';
import { createDevMockConfig } from '@/e2e/msw/dev-world';
import { createMockHandlers, undeclaredApiRequest } from '@/e2e/msw/handlers';
import type { E2EMswConfig } from '../../e2e/app/_support/contracts/msw-slots';
import { FeatureCatalogAppModel } from '../../e2e/app/_support/model/feature-catalog-app-model';
import { sessionTokenWithScopes } from '../../e2e/app/_support/session-scopes';
import {
  createFeatureLinksCatalogModel,
  createLinkableEntitlementsModel,
  createLinkableFlagsModel,
} from '../../e2e/app/feature-catalog/feature-catalog.scenarios';
import { server } from './msw-server';

// What the mocks standing in for the links of a Feature answer on the wire: the statuses, the
// problem documents (each held to a code of the API by the checks of the unit tests), the body of a
// link with none, the scopes, what is saved and what a page that serves a flag or an entitlement
// beside the Features does to them.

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
type Link = { endedAs: string | null; id: string; role?: string | null; flag?: { slug: string; type: string | null }; entitlement?: { slug: string } };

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

describe('the links of a Feature to flags, as the mocks serve them', () => {
  it('links with a role, with none, and with no body at all, and answers the link', async () => {
    install(withFeatures());

    const none = await send('PUT', '/features/csv-export/feature-flags/csv-columns');
    const empty = await send('PUT', '/features/csv-export/feature-flags/dark-theme-toggle', '{}');
    const role = await send(
      'PUT',
      '/features/csv-export/feature-flags/import-wizard',
      JSON.stringify({ role: 'AB_TEST' }),
    );

    expect([none.status, empty.status, role.status]).toEqual([200, 200, 200]);
    expect(await json<Link>(none)).toMatchObject({
      endedAs: null,
      flag: { slug: 'csv-columns', type: 'boolean' },
      role: null,
    });
    expect(await json<Link>(role)).toMatchObject({ role: 'AB_TEST' });
  });

  it('lists an array, the ended links only when includeEnded says so', async () => {
    install(withFeatures());

    const live = await json<Link[]>(await send('GET', '/features/bulk-import/feature-flags'));
    const all = await json<Link[]>(
      await send('GET', '/features/bulk-import/feature-flags?includeEnded=true'),
    );
    const off = await json<Link[]>(
      await send('GET', '/features/bulk-import/feature-flags?includeEnded=false'),
    );

    expect(live.map(({ flag }) => flag?.slug)).toEqual(['import-beta']);
    expect(off).toEqual(live);
    expect(all.map(({ endedAs }) => endedAs)).toEqual([null, 'UNLINKED', 'DELETED']);
    expect(all.at(-1)?.flag).toMatchObject({ id: null, type: null });
  });

  it('unlinks with 204 and no body, and the link is ended', async () => {
    install(withFeatures());

    const response = await send('DELETE', '/features/new-checkout/feature-flags/checkout-banner');
    const links = await json<Link[]>(
      await send('GET', '/features/new-checkout/feature-flags?includeEnded=true'),
    );

    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    expect(links.map(({ endedAs }) => endedAs).filter(Boolean)).toEqual(['UNLINKED']);
  });

  it.each([
    ['PUT', '/features/ghost/feature-flags/csv-columns', undefined, 404, 'LinkFeatureToFlag.NotFound'],
    ['PUT', '/features/csv-export/feature-flags/ghost', undefined, 404, 'LinkFeatureToFlag.FlagNotFound'],
    ['PUT', '/features/csv-export/feature-flags/new-checkout-flow', undefined, 409, 'LinkFeatureToFlag.FlagLinkedElsewhere'],
    ['PUT', '/features/csv-export/feature-flags/csv-columns', '{"role":"OWNER"}', 422, 'LinkFeatureToFlag.InvalidRole'],
    ['PUT', '/features/csv-export/feature-flags/csv-columns', '{"weight":1}', 422, 'UNPROCESSABLE'],
    ['DELETE', '/features/ghost/feature-flags/csv-columns', undefined, 404, 'UnlinkFeatureFromFlag.NotFound'],
    ['DELETE', '/features/csv-export/feature-flags/ghost', undefined, 404, 'UnlinkFeatureFromFlag.FlagNotFound'],
    ['DELETE', '/features/csv-export/feature-flags/csv-columns', undefined, 404, 'UnlinkFeatureFromFlag.NotLinked'],
    ['GET', '/features/ghost/feature-flags', undefined, 404, 'ListFeatureLinkedFlags.NotFound'],
    ['GET', '/features/csv-export/feature-flags?includeEnded=maybe', undefined, 422, 'UNPROCESSABLE'],
  ])('refuses %s %s with its status and its code', async (method, path, body, status, code) => {
    install(withFeatures());

    const response = await send(method, path, body);

    expect(response.status).toBe(status);
    expect(response.headers.get('Content-Type')).toContain('application/problem+json');
    expect((await json<Problem>(response)).code).toBe(code);
  });

  it('names the Feature that has the flag in the refusal', async () => {
    install(withFeatures());

    const response = await send('PUT', '/features/csv-export/feature-flags/new-checkout-flow');

    expect((await json<Problem>(response)).detail).toBe(
      'Feature flag "new-checkout-flow" is already linked to Feature "new-checkout"',
    );
  });
});

describe('the links of a Feature to entitlements, as the mocks serve them', () => {
  it('links, answers the same link again, lists and unlinks', async () => {
    install(withFeatures());

    const made = await send('PUT', '/features/csv-export/entitlements/api-calls');
    const again = await send('PUT', '/features/csv-export/entitlements/api-calls');
    const listed = await json<Link[]>(await send('GET', '/features/csv-export/entitlements'));
    const removed = await send('DELETE', '/features/csv-export/entitlements/api-calls');
    const ended = await json<Link[]>(
      await send('GET', '/features/csv-export/entitlements?includeEnded=true'),
    );

    expect(made.status).toBe(200);
    expect(await json<Link>(again)).toEqual(listed[0]);
    expect(removed.status).toBe(204);
    expect(ended).toMatchObject([{ endedAs: 'UNLINKED', entitlement: { slug: 'api-calls' } }]);
  });

  it.each([
    ['PUT', '/features/ghost/entitlements/seats', 404, 'LinkFeatureToEntitlement.NotFound'],
    ['PUT', '/features/csv-export/entitlements/ghost', 404, 'LinkFeatureToEntitlement.EntitlementNotFound'],
    ['PUT', '/features/csv-export/entitlements/total-usage', 422, 'LinkFeatureToEntitlement.EntitlementIsCombined'],
    ['DELETE', '/features/ghost/entitlements/seats', 404, 'UnlinkFeatureFromEntitlement.NotFound'],
    ['DELETE', '/features/csv-export/entitlements/ghost', 404, 'UnlinkFeatureFromEntitlement.EntitlementNotFound'],
    ['DELETE', '/features/csv-export/entitlements/seats', 404, 'UnlinkFeatureFromEntitlement.NotLinked'],
    ['GET', '/features/ghost/entitlements', 404, 'ListFeatureLinkedEntitlements.NotFound'],
  ])('refuses %s %s with its status and its code', async (method, path, status, code) => {
    install(withFeatures());

    const response = await send(method, path);

    expect(response.status).toBe(status);
    expect((await json<Problem>(response)).code).toBe(code);
  });

  it('refuses an AI credit entitlement while AI usage is off, and follows the capability the page declares', async () => {
    const model = createFeatureLinksCatalogModel();
    model.setAiDisabled(true);
    const config = { featureCatalog: model.serializeForMsw() };
    install(config);
    const off = await send('PUT', '/features/csv-export/entitlements/ai-credits');
    expect(off.status).toBe(403);
    expect((await json<Problem>(off)).code).toBe('AIUsage.Disabled');

    install({ ...config, aiCapability: { enabled: true } });
    expect((await send('PUT', '/features/csv-export/entitlements/ai-credits')).status).toBe(200);
    install({ ...withFeatures(), aiCapability: { enabled: false } });
    expect((await send('DELETE', '/features/csv-export/entitlements/ai-credits')).status).toBe(403);
  });
});

describe('the Features narrowed by a flag or an entitlement, as the mocks serve them', () => {
  it('lists the Features live linked to the object, and an empty page for a slug nothing has', async () => {
    install(withFeatures());

    const byFlag = await json<{ items: Array<{ slug: string }> }>(
      await send('GET', '/features?flag=new-checkout-flow'),
    );
    const byEntitlement = await json<{ items: Array<{ slug: string }> }>(
      await send('GET', '/features?entitlement=seats'),
    );
    const none = await json<{ hasMore: boolean; items: unknown[] }>(
      await send('GET', '/features?flag=ghost&entitlement=seats'),
    );

    expect(byFlag.items.map(({ slug }) => slug)).toEqual(['new-checkout']);
    expect(byEntitlement.items.map(({ slug }) => slug)).toEqual(['team-workspaces']);
    expect(none).toEqual({ hasMore: false, items: [] });
  });

  it('refuses a slug out of bounds, and reads a value with nothing in it as no filter', async () => {
    install(withFeatures());

    const refused = await send('GET', '/features?flag=New-Dashboard');
    const all = await json<{ items: unknown[] }>(await send('GET', '/features?flag=&entitlement='));

    expect(refused.status).toBe(422);
    expect(await json<{ errors: Array<{ location: string }> }>(refused)).toMatchObject({
      errors: [{ location: 'query.flag' }],
    });
    expect(all.items).toHaveLength(14);
  });

  it('warns on archiving of the Instances granted an entitlement, over the wire', async () => {
    install(withFeatures());

    const response = await send(
      'POST',
      '/features/team-workspaces/change-stage',
      JSON.stringify({ stage: 'ARCHIVED' }),
    );

    expect((await json<{ warnings: unknown[] }>(response)).warnings).toEqual([
      expect.objectContaining({ code: 'ARCHIVED_WITH_GRANTED_INSTANCES', instanceCount: 3 }),
    ]);
  });
});

describe('the scopes of the links, as the API asks for them', () => {
  it('lets a session that may write link, unlink and read, and a reader read only', async () => {
    install(withFeatures());
    const writer = asSession(['write:features']);
    const reader = asSession(['read:features']);

    expect((await send('PUT', '/features/csv-export/feature-flags/csv-columns', undefined, writer)).status).toBe(200);
    expect((await send('GET', '/features/csv-export/feature-flags', undefined, reader)).status).toBe(200);
    expect((await send('GET', '/features/csv-export/entitlements', undefined, reader)).status).toBe(200);
    for (const [method, path] of [
      ['PUT', '/features/csv-export/feature-flags/dark-theme-toggle'],
      ['DELETE', '/features/csv-export/feature-flags/csv-columns'],
      ['PUT', '/features/csv-export/entitlements/seats'],
      ['DELETE', '/features/csv-export/entitlements/seats'],
    ] as const) {
      const response = await send(method, path, undefined, reader);

      expect(response.status).toBe(403);
      expect((await json<Problem>(response)).code).toBe('Auth.MissingScope');
    }
    const unreadable = await send('GET', '/features/csv-export/feature-flags', undefined, asSession(['read:entitlements']));
    expect(unreadable.status).toBe(403);
  });

  it('checks the role before the scope, as the schema is read before it', async () => {
    install(withFeatures());

    const response = await send(
      'PUT',
      '/features/csv-export/feature-flags/csv-columns',
      '{"role":"OWNER"}',
      asSession(['read:features']),
    );

    expect(response.status).toBe(422);
  });
});

describe('what the mocks save of the links', () => {
  it('saves the slot after a link, an unlink and a link that changes nothing, and a reload serves them', async () => {
    const saved: Array<[keyof E2EMswConfig, unknown]> = [];
    install(withFeatures(), (slot, state) => saved.push([slot, state]));

    await send('PUT', '/features/csv-export/feature-flags/csv-columns', '{"role":"GATING"}');
    await send('PUT', '/features/csv-export/entitlements/api-calls');
    await send('DELETE', '/features/csv-export/entitlements/api-calls');

    expect(saved.map(([slot]) => slot)).toEqual(['featureCatalog', 'featureCatalog', 'featureCatalog']);
    const reloaded = FeatureCatalogAppModel.fromSerialized(saved.at(-1)?.[1] as never);
    expect(reloaded.listFeatureLinkedFlags('csv-export')[0]).toMatchObject({ role: 'GATING' });
    expect(reloaded.listFeatureLinkedEntitlements('csv-export', { includeEnded: true })).toHaveLength(1);
  });

  it('saves nothing for a read, unless a refusal was armed that the read has just met', async () => {
    const saved: unknown[] = [];
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem('listFeatureLinkedFlags', {
      code: 'ListFeatureLinkedFlags.NotFound',
      detail: 'Feature "bulk-import" not found',
      status: 404,
    });
    install({ featureCatalog: model.serializeForMsw() }, (_, state) => saved.push(state));

    await send('GET', '/features/bulk-import/entitlements');
    expect(saved).toHaveLength(0);
    expect((await send('GET', '/features/bulk-import/feature-flags')).status).toBe(404);
    expect(saved).toHaveLength(1);
    expect((await send('GET', '/features/bulk-import/feature-flags')).status).toBe(200);
  });
});

describe('a page that serves the flags and the entitlements beside the Features', () => {
  const world = (): E2EMswConfig => ({
    ...withFeatures(),
    entitlements: createLinkableEntitlementsModel().serializeForMsw(),
    featureFlags: createLinkableFlagsModel().serializeForMsw(),
  });

  it('links the flags of the page: one it has not is not found, one it renamed is shown renamed', async () => {
    install(world());

    const renamed = await send(
      'PUT',
      '/feature-flags/csv-columns',
      JSON.stringify({
        ...(await json<Record<string, unknown>>(await send('GET', '/feature-flags/csv-columns'))),
        name: 'CSV columns v2',
      }),
    );
    expect(renamed.status).toBe(200);
    await send('PUT', '/features/csv-export/feature-flags/csv-columns');

    const [link] = await json<Link[]>(await send('GET', '/features/csv-export/feature-flags'));
    expect(link?.flag).toMatchObject({ slug: 'csv-columns' });
  });

  it('ends the link of a flag that is deleted, saves the Features, and leaves a refused deletion alone', async () => {
    const saved: Array<[keyof E2EMswConfig, unknown]> = [];
    install(world(), (slot, state) => saved.push([slot, state]));

    expect((await send('DELETE', '/feature-flags/checkout-banner')).status).toBe(204);

    const ended = await json<Link[]>(
      await send('GET', '/features/new-checkout/feature-flags?includeEnded=true'),
    );
    expect(ended.find(({ flag }) => flag?.slug === 'checkout-banner')).toMatchObject({
      endedAs: 'DELETED',
      flag: { id: null, type: null },
    });
    // The Features are saved by the hook, before the flags are by their own handler.
    expect(saved.map(([slot]) => slot)).toEqual(['featureCatalog', 'featureFlags']);
    // Not found, so it ends nothing and saves nothing.
    expect((await send('DELETE', '/feature-flags/ghost')).status).toBe(404);
    expect(saved).toHaveLength(2);
    expect(
      (await send('PUT', '/features/csv-export/feature-flags/checkout-banner')).status,
    ).toBe(404);
  });

  it('ends the links of an entitlement that is deleted, and keeps those of one whose deletion is refused', async () => {
    install(world());

    expect((await send('DELETE', '/entitlements/audit-retention')).status).toBe(204);
    const ended = await json<Link[]>(
      await send('GET', '/features/team-workspaces/entitlements?includeEnded=true'),
    );
    expect(ended.map(({ endedAs }) => endedAs)).toEqual([null, null, 'DELETED']);

    // A combined entitlement that sums one is kept by its source: the deletion is refused.
    expect((await send('DELETE', '/entitlements/seats')).status).toBe(409);
    const kept = await json<Link[]>(await send('GET', '/features/team-workspaces/entitlements'));
    expect(kept.map(({ entitlement }) => entitlement?.slug)).toContain('seats');
  });
});

describe('a page that serves a flag or an entitlement and no Feature', () => {
  it('answers the Features narrowed by the flag or the entitlement with an empty page, and the others as undeclared', async () => {
    install({ featureFlags: createLinkableFlagsModel().serializeForMsw() });
    install({ entitlements: createLinkableEntitlementsModel().serializeForMsw() });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    for (const query of ['flag=csv-columns', 'entitlement=seats']) {
      const response = await send('GET', `/features?${query}`);
      expect(await json(response)).toEqual({ hasMore: false, items: [] });
    }
    await expect(send('GET', '/features')).rejects.toThrow();
    await expect(send('GET', '/features/csv-export/feature-flags')).rejects.toThrow();
    error.mockRestore();
  });

  it('lets an installed Feature slot answer before the fallback of the flag or the entitlement', async () => {
    install({
      ...withFeatures(),
      entitlements: createLinkableEntitlementsModel().serializeForMsw(),
      featureFlags: createLinkableFlagsModel().serializeForMsw(),
    });

    const page = await json<{ items: unknown[] }>(await send('GET', '/features?flag=new-checkout-flow'));

    expect(page.items).toHaveLength(1);
  });

  it('serves the pickers of a Feature that no flag or entitlement is served beside as empty pages', async () => {
    install(withFeatures());

    expect(await json(await send('GET', '/feature-flags'))).toEqual({ hasMore: false, items: [] });
    expect(await json(await send('GET', '/entitlements'))).toEqual({ hasMore: false, items: [] });
  });
});

describe('the links of the dev world', () => {
  const installDevWorld = () =>
    server.use(
      ...createMockHandlers(createDevMockConfig(), 'off', undefined, true),
      undeclaredApiRequest,
    );

  it('are served by the mocks of dev:mock: each Feature linked to what shares its slug, an ended link, and Instances granted the seats', async () => {
    installDevWorld();

    const checkout = await json<Link[]>(await send('GET', '/features/new-checkout/feature-flags'));
    const exports = await json<Link[]>(
      await send('GET', '/features/report-exports/entitlements?includeEnded=true'),
    );
    const byEntitlement = await json<{ items: Array<{ slug: string }> }>(
      await send('GET', '/features?entitlement=seats'),
    );
    const archived = await json<{ warnings: Array<{ code: string; instanceCount: number }> }>(
      await send('POST', '/features/seats/change-stage', JSON.stringify({ stage: 'ARCHIVED' })),
    );

    expect(checkout).toMatchObject([{ flag: { slug: 'new-checkout', type: 'boolean' }, role: 'ROLLOUT' }]);
    expect(exports.map(({ endedAs }) => endedAs)).toEqual([null, 'UNLINKED']);
    expect(byEntitlement.items.map(({ slug }) => slug)).toEqual(['seats']);
    expect(archived.warnings[0]).toMatchObject({ code: 'ARCHIVED_WITH_GRANTED_INSTANCES' });
  });

  it('end the link of a flag deleted in the console, as the API does', async () => {
    installDevWorld();

    expect((await send('DELETE', '/feature-flags/homepage-redesign')).status).toBe(204);

    const links = await json<Link[]>(
      await send('GET', '/features/homepage-redesign/feature-flags?includeEnded=true'),
    );
    expect(links).toMatchObject([{ endedAs: 'DELETED', flag: { id: null } }]);
  });
});
