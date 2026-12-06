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
  handleCreateDeploymentZone,
  handleListDeploymentZones,
} from '@/api-client/msw.gen';
import { releaseManagementOverviewQueryOptions } from '@/domains/release-management';
import { graphqlOperationHandler } from '@/e2e/msw/handler-factory';
// For its side effect: the REST client then throws an `ApiError`, which carries the
// words of the API's refusal.
import '@/lib/api/bootstrap';
import { deploymentZonesQueryOptions } from '../queries';
import { useDeploymentZoneForm } from './use-deployment-zone-form';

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

/** The API as the form sees it: the zones it holds, the reads of both lists, the creations it received. */
function serveZones(initial: DeploymentZone[]) {
  const api = {
    created: [] as unknown[],
    listReads: 0,
    overviewReads: 0,
    zones: [...initial],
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
    handleCreateDeploymentZone(async ({ request }) => {
      const body = await request.json();
      api.created.push(body);
      api.zones.push(zone(body.slug ?? 'generated-slug', body.name));

      return HttpResponse.json(api.zones.at(-1)!, { status: 201 });
    }),
  );

  return api;
}

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

/** The form, with the two lists the zones page keeps on screen beside it. */
function mountForm(onSuccess = vi.fn()) {
  const view = renderHook(
    () => ({
      form: useDeploymentZoneForm({ onSuccess }),
      list: useQuery(deploymentZonesQueryOptions),
      overview: useQuery(releaseManagementOverviewQueryOptions),
    }),
    { wrapper },
  );

  return { onSuccess, ...view };
}

type Mounted = ReturnType<typeof mountForm>;

/** Types the fields the way the form dialog does, then sends. */
const fillAndSubmit = async (
  { result }: Mounted,
  values: { description: string; name: string; slug?: string; type: string },
) => {
  await act(async () => {
    for (const [field, value] of Object.entries(values)) {
      result.current.form.form.setFieldValue(field as never, value as never);
    }
  });
  await act(() => result.current.form.form.handleSubmit());
};

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });
  toast.error.mockReset();
  toast.success.mockReset();
});

describe('the form that creates a zone', () => {
  it('sends the zone, refreshes the zones and the overview, and confirms', async () => {
    const api = serveZones([zone('production-eu', 'Production EU')]);
    const view = mountForm();
    await waitFor(() => expect(view.result.current.list.data).toBeDefined());
    await waitFor(() => expect(view.result.current.overview.data).toBeDefined());
    expect([api.listReads, api.overviewReads]).toEqual([1, 1]);

    await fillAndSubmit(view, {
      description: 'EU staging',
      name: 'Staging EU',
      slug: 'staging-eu',
      type: 'staging',
    });

    // A creation carries no release: a zone is deployed to from its own dialog.
    expect(api.created).toEqual([
      {
        description: 'EU staging',
        name: 'Staging EU',
        slug: 'staging-eu',
        type: 'staging',
      },
    ]);
    // The two lists that show zones are read again, and show the new one.
    await waitFor(() =>
      expect(
        view.result.current.list.data?.items.map(({ slug }) => slug),
      ).toEqual(['production-eu', 'staging-eu']),
    );
    expect([api.listReads, api.overviewReads]).toEqual([2, 2]);
    expect(
      view.result.current.overview.data?.[0]?.deploymentZones?.map(
        ({ slug }) => slug,
      ),
    ).toEqual(['production-eu', 'staging-eu']);
    expect(toast.success).toHaveBeenCalledWith(
      'Features.Releases.Success.zoneCreated',
    );
    expect(toast.error).not.toHaveBeenCalled();
    expect(view.onSuccess).toHaveBeenCalledTimes(1);
  });

  it('leaves the slug out when it was left empty, so that the API generates it', async () => {
    const api = serveZones([]);
    const view = mountForm();

    await fillAndSubmit(view, {
      description: 'EU staging',
      name: 'Staging EU',
      type: 'staging',
    });

    expect(api.created).toEqual([
      { description: 'EU staging', name: 'Staging EU', type: 'staging' },
    ]);
    expect(view.onSuccess).toHaveBeenCalledTimes(1);
  });

  it('says what the API said when it refuses the zone, keeps the form, and refreshes nothing', async () => {
    const api = serveZones([zone('production-eu', 'Production EU')]);
    const detail = 'The slug "staging-eu" is already used by another zone';
    server.use(
      handleCreateDeploymentZone(async ({ request }) => {
        api.created.push(await request.json());

        return HttpResponse.json({ detail, status: 422 }, { status: 422 });
      }),
    );
    const view = mountForm();
    await waitFor(() => expect(view.result.current.list.data).toBeDefined());
    await waitFor(() => expect(view.result.current.overview.data).toBeDefined());

    await fillAndSubmit(view, {
      description: 'EU staging',
      name: 'Staging EU',
      slug: 'staging-eu',
      type: 'staging',
    });

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(detail));
    expect(api.created).toHaveLength(1);
    expect(toast.success).not.toHaveBeenCalled();
    expect(view.onSuccess).not.toHaveBeenCalled();
    // What was typed stays, to be corrected and sent again.
    expect(view.result.current.form.form.state.values).toMatchObject({
      name: 'Staging EU',
      slug: 'staging-eu',
    });
    expect(view.result.current.form.isLoading).toBe(false);
    expect([api.listReads, api.overviewReads]).toEqual([1, 1]);
  });
});
