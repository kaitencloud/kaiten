import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { HttpResponse } from 'msw/http';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { DeploymentZone } from '@/api-client';
import {
  getDeploymentZoneBySlugQueryKey,
  listDeploymentZonesQueryKey,
} from '@/api-client/@tanstack/react-query.gen';
import {
  handleGetDeploymentZoneBySlug,
  handleUpdateDeploymentZone,
} from '@/api-client/msw.gen';
// For its side effect: the REST client then throws an `ApiError`, which carries the
// words of the API's refusal.
import '@/lib/api/bootstrap';
import { getApiErrorMessage } from '@/lib/errors';
import { useSaveDeploymentZoneFields } from '../use-save-deployment-zone-fields';

let queryClient: QueryClient;

vi.mock('@tanstack/react-router', () => ({
  useRouteContext: () => ({ queryClient }),
}));

const opened = {
  description: 'EU production',
  id: 'zone-1',
  metadata: { region: 'eu' },
  name: 'Production EU',
  releaseId: 'release-1',
  slug: 'production-eu',
  type: 'production',
} as unknown as DeploymentZone;

// The read that the page of the zone is drawn from.
const zonePageKey = getDeploymentZoneBySlugQueryKey({
  path: { deploymentZoneSlug: 'production-eu' },
});

type Update = { body: unknown; deploymentZoneSlug: string };

let stored: DeploymentZone;
let updates: Update[];

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });
  stored = opened;
  updates = [];
  server.use(
    handleGetDeploymentZoneBySlug(() => HttpResponse.json(stored)),
    handleUpdateDeploymentZone(async ({ params, request }) => {
      updates.push({
        body: await request.json(),
        deploymentZoneSlug: params.deploymentZoneSlug,
      });

      return new HttpResponse(null, { status: 204 });
    }),
  );
});

describe('saving a field of a zone edited in place', () => {
  it('sends the zone as it stands with the one field changed, and no release', async () => {
    const { result } = renderHook(() => useSaveDeploymentZoneFields(opened), {
      wrapper,
    });

    await act(() => result.current({ type: 'dedicated' }));

    expect(updates).toEqual([
      {
        body: {
          description: 'EU production',
          metadata: { region: 'eu' },
          name: 'Production EU',
          type: 'dedicated',
        },
        deploymentZoneSlug: 'production-eu',
      },
    ]);
  });

  it('keeps what changed on the server since the page read the zone', async () => {
    const { result } = renderHook(() => useSaveDeploymentZoneFields(opened), {
      wrapper,
    });
    // Another tab renamed the zone, changed its metadata and deployed another release.
    stored = {
      ...opened,
      metadata: { region: 'us' },
      name: 'Production EMEA',
      releaseId: 'release-9',
    };

    await act(() => result.current({ description: 'Primary EU traffic' }));

    expect(updates).toEqual([
      {
        body: {
          description: 'Primary EU traffic',
          metadata: { region: 'us' },
          name: 'Production EMEA',
          type: 'production',
        },
        deploymentZoneSlug: 'production-eu',
      },
    ]);
  });

  it('says the zone is gone when it was deleted meanwhile, and writes nothing', async () => {
    const { result } = renderHook(() => useSaveDeploymentZoneFields(opened), {
      wrapper,
    });
    server.use(
      handleGetDeploymentZoneBySlug(() =>
        HttpResponse.json(
          { detail: 'The deployment zone does not exist', status: 404 },
          { status: 404 },
        ),
      ),
    );

    const failure = await act(() =>
      result.current({ name: 'Production EMEA' }).catch((error) => error),
    );

    expect(getApiErrorMessage(failure)).toBe(
      'The deployment zone does not exist',
    );
    expect(updates).toEqual([]);
  });

  it('marks the zone of its page and the list as out of date, so that both show what was saved', async () => {
    const { result } = renderHook(() => useSaveDeploymentZoneFields(opened), {
      wrapper,
    });
    queryClient.setQueryData(zonePageKey, opened);
    queryClient.setQueryData(listDeploymentZonesQueryKey(), {
      hasMore: false,
      items: [opened],
    });

    await act(() => result.current({ name: 'Production EMEA' }));

    expect(queryClient.getQueryState(zonePageKey)?.isInvalidated).toBe(true);
    expect(
      queryClient.getQueryState(listDeploymentZonesQueryKey())?.isInvalidated,
    ).toBe(true);
  });
});
