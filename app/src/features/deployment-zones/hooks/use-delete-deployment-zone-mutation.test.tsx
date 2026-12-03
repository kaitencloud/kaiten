import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { HttpResponse } from 'msw/http';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { DeploymentZone } from '@/api-client';
import {
  handleDeleteDeploymentZone,
  handleListDeploymentZones,
} from '@/api-client/msw.gen';
import { releaseManagementOverviewQueryOptions } from '@/domains/release-management';
import { graphqlOperationHandler } from '@/e2e/msw/handler-factory';
// For its side effect: the REST client then throws an `ApiError`.
import '@/lib/api/bootstrap';
import { deploymentZonesQueryOptions } from '../queries';
import { useDeleteDeploymentZoneMutation } from './use-delete-deployment-zone-mutation';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

let queryClient: QueryClient;

vi.mock('@tanstack/react-router', () => ({
  useRouteContext: () => ({ queryClient }),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('sonner', () => ({ toast }));

const zone = (slug: string, name: string) =>
  ({
    description: `${name} zone`,
    id: `id-${slug}`,
    name,
    slug,
    type: 'staging',
  }) as unknown as DeploymentZone;

const production = zone('production-eu', 'Production EU');
const staging = zone('staging-eu', 'Staging EU');

/** The API as the page sees it: the zones, the reads of both lists, the deletions received. */
function serveZones() {
  const api = {
    deleted: [] as string[],
    listReads: 0,
    overviewReads: 0,
    zones: [production, staging],
  };

  server.use(
    handleListDeploymentZones(() => {
      api.listReads += 1;

      return HttpResponse.json({ hasMore: false, items: api.zones });
    }),
    graphqlOperationHandler({
      GetReleaseManagementOverview: () => {
        api.overviewReads += 1;

        return {
          releases: {
            hasMore: false,
            items: [
              {
                components: [],
                createdAt: '2026-01-01T00:00:00.000Z',
                createdBy: { id: 'user-1', name: 'User 1' },
                deploymentZones: api.zones,
                description: 'First release',
                id: 'release-1',
                instances: [],
                slug: 'v1',
                version: 'v1',
              },
            ],
            nextCursor: null,
          },
        };
      },
    }),
    handleDeleteDeploymentZone(({ params }) => {
      api.deleted.push(params.deploymentZoneSlug);
      api.zones = api.zones.filter(
        ({ slug }) => slug !== params.deploymentZoneSlug,
      );

      return new HttpResponse(null, { status: 204 });
    }),
  );

  return api;
}

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

/** The mutation of one zone, with the two lists the zones page keeps on screen beside it. */
async function mountDelete(target: DeploymentZone) {
  const view = renderHook(
    () => ({
      delete: useDeleteDeploymentZoneMutation(target),
      list: useQuery(deploymentZonesQueryOptions),
      overview: useQuery(releaseManagementOverviewQueryOptions),
    }),
    { wrapper },
  );
  await waitFor(() => expect(view.result.current.list.data).toBeDefined());
  await waitFor(() => expect(view.result.current.overview.data).toBeDefined());

  return view;
}

const slugsOfList = (view: Awaited<ReturnType<typeof mountDelete>>) =>
  view.result.current.list.data?.items.map(({ slug }) => slug);
const slugsOfOverview = (view: Awaited<ReturnType<typeof mountDelete>>) =>
  view.result.current.overview.data?.[0]?.deploymentZones?.map(
    ({ slug }) => slug,
  );

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });
  toast.error.mockReset();
  toast.success.mockReset();
});

describe('deleting a deployment zone', () => {
  it('deletes the zone, which leaves the list and the overview, and confirms', async () => {
    const api = serveZones();
    const view = await mountDelete(staging);
    expect(slugsOfList(view)).toEqual(['production-eu', 'staging-eu']);
    expect(slugsOfOverview(view)).toEqual(['production-eu', 'staging-eu']);

    await act(() => view.result.current.delete.mutateAsync({
      path: { deploymentZoneSlug: 'staging-eu' },
    }));

    expect(api.deleted).toEqual(['staging-eu']);
    // Both are read again, and what they show is what the API holds now.
    await waitFor(() => expect(api.overviewReads).toBe(2));
    await waitFor(() => expect(slugsOfOverview(view)).toEqual(['production-eu']));
    expect(slugsOfList(view)).toEqual(['production-eu']);
    expect(api.listReads).toBe(2);
    expect(toast.success).toHaveBeenCalledWith(
      'Features.Releases.Success.zoneDeleted',
    );
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('takes the zone off the list at once, before the API has answered', async () => {
    const api = serveZones();
    let answer: () => void = () => {};
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      handleDeleteDeploymentZone(async ({ params }) => {
        await answered;
        api.deleted.push(params.deploymentZoneSlug);

        return new HttpResponse(null, { status: 204 });
      }),
    );
    const view = await mountDelete(staging);

    let deletion: Promise<unknown> = Promise.resolve();
    act(() => {
      deletion = view.result.current.delete.mutateAsync({
        path: { deploymentZoneSlug: 'staging-eu' },
      });
    });

    await waitFor(() => expect(slugsOfList(view)).toEqual(['production-eu']));
    expect(api.deleted).toEqual([]);
    answer();
    await act(() => deletion);
  });

  it('puts the zone back and says so when the API refuses to delete it', async () => {
    const api = serveZones();
    // The read that follows the refusal waits to be released: until then, the
    // lists show what the mutation itself left in the cache, not what the API holds.
    let release: () => void = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      handleDeleteDeploymentZone(({ params }) => {
        api.deleted.push(params.deploymentZoneSlug);

        return HttpResponse.json(
          { detail: 'The zone still runs instances', status: 409 },
          { status: 409 },
        );
      }),
      handleListDeploymentZones(async () => {
        api.listReads += 1;
        if (api.listReads > 1) {
          await released;
        }

        return HttpResponse.json({ hasMore: false, items: api.zones });
      }),
    );
    const view = await mountDelete(staging);
    expect(api.listReads).toBe(1);

    let deletion: Promise<unknown> = Promise.resolve();
    act(() => {
      deletion = view.result.current.delete
        .mutateAsync({ path: { deploymentZoneSlug: 'staging-eu' } })
        .catch(() => undefined);
    });

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Features.Releases.deleteZoneError',
      ),
    );
    expect(api.deleted).toEqual(['staging-eu']);
    expect(toast.success).not.toHaveBeenCalled();
    // The second read of the list is still held: the zone is back because the
    // mutation put it back, not because the list was read again.
    await waitFor(() => expect(api.listReads).toBe(2));
    expect(slugsOfList(view)).toEqual(['production-eu', 'staging-eu']);

    release();
    await act(() => deletion);
    await waitFor(() => expect(api.overviewReads).toBe(2));
    expect(slugsOfList(view)).toEqual(['production-eu', 'staging-eu']);
    expect(slugsOfOverview(view)).toEqual(['production-eu', 'staging-eu']);
  });
});
