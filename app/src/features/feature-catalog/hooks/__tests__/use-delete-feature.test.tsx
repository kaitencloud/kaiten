import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import {
  getFeatureQueryKey,
  listFeatureHistoryInfiniteQueryKey,
  listFeatureHistoryQueryKey,
  listFeaturesQueryKey,
} from '@/api-client/@tanstack/react-query.gen';
import { handleDeleteFeature } from '@/api-client/msw.gen';
import { allFeaturesOptions } from '@/lib/api/all-pages-query-options';
import {
  createTestClient,
  refusal,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { buildFeature } from '../../../../../e2e/app/_support/fixtures';
import { featureQueryOptions } from '../../queries';
import { useDeleteFeature } from '../use-delete-feature';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
const navigate = vi.hoisted(() => vi.fn());

vi.mock('sonner', () => ({ toast }));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));

useBillingTexts();

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
  navigate.mockReset();
  navigate.mockResolvedValue(undefined);
});

const SAVED_VIEWS = buildFeature({ name: 'Saved views', slug: 'saved-views' });

// What the screens of the Features hold in the cache: the list, the Feature and its history,
// and the same of another Feature.
function filledClient() {
  const client = createTestClient();
  const keys = {
    detail: featureQueryOptions('saved-views').queryKey,
    history: listFeatureHistoryInfiniteQueryKey({
      path: { featureSlug: 'saved-views' },
      query: { limit: 50 },
    }),
    list: allFeaturesOptions().queryKey,
    other: getFeatureQueryKey({ path: { featureSlug: 'csv-export' } }),
    otherHistory: listFeatureHistoryInfiniteQueryKey({
      path: { featureSlug: 'csv-export' },
      query: { limit: 50 },
    }),
  };
  client.setQueryData(keys.list, { hasMore: false, items: [SAVED_VIEWS] });
  client.setQueryData(keys.detail, SAVED_VIEWS);
  client.setQueryData(keys.history, { pageParams: [], pages: [] });
  client.setQueryData(
    keys.other,
    buildFeature({ name: 'CSV', slug: 'csv-export' }),
  );
  client.setQueryData(keys.otherHistory, { pageParams: [], pages: [] });

  return { client, keys };
}

function renderDelete(client: QueryClient) {
  return renderHook(() => useDeleteFeature('saved-views'), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}

function serveDelete() {
  const requests: string[] = [];
  server.use(
    handleDeleteFeature(({ params }) => {
      requests.push(String(params.featureSlug));

      return new HttpResponse(null, { status: 204 });
    }),
  );

  return requests;
}

const isStale = (client: QueryClient, key: readonly unknown[]) =>
  client.getQueryState(key)?.isInvalidated === true;

describe('the mutation that deletes a Feature', () => {
  it('asks the API to delete the Feature of the slug it was given, and says it in a toast', async () => {
    const requests = serveDelete();
    const { client } = filledClient();
    const { result } = renderDelete(client);

    await act(async () => result.current.remove());

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'Feature deleted successfully',
      ),
    );
    expect(requests).toEqual(['saved-views']);
  });

  it('reads the lists again, though none is on screen, goes to the list and forgets the Feature, in that order', async () => {
    serveDelete();
    const { client, keys } = filledClient();
    const order: string[] = [];
    let detailThereAtNavigation: boolean | undefined;
    toast.success.mockImplementation(() => order.push('toast'));
    vi.spyOn(client, 'invalidateQueries').mockImplementation(
      async (filters) => {
        order.push(`invalidate ${filters?.refetchType ?? 'active'}`);
      },
    );
    navigate.mockImplementation(async (options: unknown) => {
      order.push(`navigate ${JSON.stringify(options)}`);
      detailThereAtNavigation = client.getQueryData(keys.detail) !== undefined;
    });
    vi.spyOn(client, 'removeQueries').mockImplementation(() => {
      order.push('forget');
    });
    const { result } = renderDelete(client);

    await act(async () => result.current.remove());

    await waitFor(() => expect(order).toContain('forget'));
    // The page of the Feature and its history are the two things forgotten.
    expect(order).toEqual([
      'toast',
      'invalidate all',
      'navigate {"to":"/catalog/features"}',
      'forget',
      'forget',
    ]);
    // The page of the Feature observes it: it is not dropped until the page has been left.
    expect(detailThereAtNavigation).toBe(true);
  });

  it('marks the lists stale and nothing else, and drops the page of the Feature and its history, not another’s', async () => {
    serveDelete();
    const { client, keys } = filledClient();
    const { result } = renderDelete(client);

    await act(async () => result.current.remove());

    await waitFor(() =>
      expect(client.getQueryData(keys.detail)).toBeUndefined(),
    );
    expect(client.getQueryData(keys.history)).toBeUndefined();
    expect(isStale(client, keys.list)).toBe(true);
    expect(client.getQueryData(keys.other)).toBeDefined();
    expect(client.getQueryData(keys.otherHistory)).toBeDefined();
    expect(isStale(client, keys.other)).toBe(false);
  });

  it('asks the lists to be read again whether or not one is on screen', async () => {
    serveDelete();
    const { client } = filledClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderDelete(client);

    await act(async () => result.current.remove());

    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({
        queryKey: listFeaturesQueryKey(),
        refetchType: 'all',
      }),
    );
  });

  it('is sent once, however many times it is asked for before the API has answered', async () => {
    const requests: string[] = [];
    let answer!: () => void;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      handleDeleteFeature(async ({ params }) => {
        requests.push(String(params.featureSlug));
        await answered;

        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { client } = filledClient();
    const { result } = renderDelete(client);

    await act(async () => {
      result.current.remove();
      result.current.remove();
      result.current.remove();
    });
    await waitFor(() => expect(requests).toHaveLength(1));
    await waitFor(() => expect(result.current.isPending).toBe(true));

    answer();
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(requests).toHaveLength(1);
  });

  it('can be asked for again after a refusal', async () => {
    let attempts = 0;
    server.use(
      handleDeleteFeature(() => {
        attempts += 1;

        return attempts === 1
          ? refusal(503, { detail: 'try again later' })
          : new HttpResponse(null, { status: 204 });
      }),
    );
    const { client } = filledClient();
    const { result } = renderDelete(client);

    await act(async () => result.current.remove());
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    await act(async () => result.current.remove());

    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(attempts).toBe(2);
  });
});

describe('when the API refuses the delete because the Feature left Planned meanwhile', () => {
  const leftPlanned = () =>
    server.use(
      handleDeleteFeature(() =>
        refusal(409, {
          code: 'DeleteFeature.LeftPlanned',
          detail:
            'Feature "saved-views" has left PLANNED: it is history and cannot be deleted; archive it instead by changing its stage to ARCHIVED',
        }),
      ),
    );

  it('says it in a toast, in the API’s words, and goes nowhere', async () => {
    leftPlanned();
    const { client } = filledClient();
    const { result } = renderDelete(client);

    await act(async () => result.current.remove());

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Feature "saved-views" has left PLANNED: it is history and cannot be deleted; archive it instead by changing its stage to ARCHIVED',
      ),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('reads the Feature, the lists and its history again, so that the control that offered the delete changes to Archive', async () => {
    leftPlanned();
    const { client, keys } = filledClient();
    const { result } = renderDelete(client);

    await act(async () => result.current.remove());

    await waitFor(() => expect(isStale(client, keys.detail)).toBe(true));
    expect(isStale(client, keys.list)).toBe(true);
    expect(isStale(client, keys.history)).toBe(true);
    // Nothing is dropped: the Feature is there, and its page still draws it.
    expect(client.getQueryData(keys.detail)).toEqual(SAVED_VIEWS);
    expect(isStale(client, keys.other)).toBe(false);
  });

  it('asks for the history by the key that reaches the pages the timeline read', async () => {
    leftPlanned();
    const { client } = filledClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderDelete(client);

    await act(async () => result.current.remove());

    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({
        queryKey: listFeatureHistoryQueryKey({
          path: { featureSlug: 'saved-views' },
        }),
      }),
    );
  });
});
