import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { Feature, FeatureStageChange, FeatureWarning } from '@/api-client';
import {
  getFeatureQueryKey,
  listFeatureHistoryInfiniteQueryKey,
} from '@/api-client/@tanstack/react-query.gen';
import { handleChangeFeatureStage } from '@/api-client/msw.gen';
import { allFeaturesOptions } from '@/lib/api/all-pages-query-options';
import {
  createTestClient,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { buildFeature } from '../../../../../e2e/app/_support/fixtures';
import { GA_WITHOUT_CARRIER } from '../../../../../e2e/app/_support/model/feature-catalog-rules';
import { featureQueryOptions } from '../../queries';
import { useChangeFeatureStage } from '../use-change-feature-stage';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('sonner', () => ({ toast }));

useBillingTexts();

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
});

const BEFORE = buildFeature({
  name: 'Dark mode',
  slug: 'dark-mode',
  stage: 'BETA',
});
const AFTER: Feature = { ...BEFORE, deletable: false, stage: 'GA' };

// What the screens of the Features hold in the cache: the list, the Feature and its history,
// and the same of another Feature.
function filledClient() {
  const client = createTestClient();
  const keys = {
    history: listFeatureHistoryInfiniteQueryKey({
      path: { featureSlug: 'dark-mode' },
      query: { limit: 50 },
    }),
    list: allFeaturesOptions().queryKey,
    one: featureQueryOptions('dark-mode').queryKey,
    other: getFeatureQueryKey({ path: { featureSlug: 'csv-export' } }),
    otherHistory: listFeatureHistoryInfiniteQueryKey({
      path: { featureSlug: 'csv-export' },
      query: { limit: 50 },
    }),
  };
  client.setQueryData(keys.list, { hasMore: false, items: [BEFORE] });
  client.setQueryData(keys.one, BEFORE);
  client.setQueryData(keys.history, { pageParams: [], pages: [] });
  client.setQueryData(
    keys.other,
    buildFeature({ name: 'CSV', slug: 'csv-export' }),
  );
  client.setQueryData(keys.otherHistory, { pageParams: [], pages: [] });

  return { client, keys };
}

function renderChange(client: QueryClient) {
  return renderHook(() => useChangeFeatureStage(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}

function serveChange(warnings: FeatureWarning[] = []) {
  const requests: FeatureStageChange[] = [];
  server.use(
    handleChangeFeatureStage(async ({ request }) => {
      requests.push((await request.json()) as FeatureStageChange);

      return HttpResponse.json({ feature: AFTER, warnings });
    }),
  );

  return requests;
}

const isStale = (client: QueryClient, key: readonly unknown[]) =>
  client.getQueryState(key)?.isInvalidated === true;

const change = (stage: FeatureStageChange['stage'] = 'GA') => ({
  body: { stage },
  path: { featureSlug: 'dark-mode' },
});

describe('the mutation that changes the stage of a Feature', () => {
  it('puts the Feature the API answered in the cache of its page, as it is, with no read of it', async () => {
    const requests = serveChange();
    const { client, keys } = filledClient();
    const { result } = renderChange(client);

    await act(() => result.current.mutateAsync(change()));

    expect(requests).toEqual([{ stage: 'GA' }]);
    expect(client.getQueryData(keys.one)).toEqual(AFTER);
    expect(isStale(client, keys.one)).toBe(false);
  });

  it('marks the lists and the history of the Feature stale, and not another Feature’s', async () => {
    serveChange();
    const { client, keys } = filledClient();
    const { result } = renderChange(client);

    await act(() => result.current.mutateAsync(change()));

    expect(isStale(client, keys.list)).toBe(true);
    expect(isStale(client, keys.history)).toBe(true);
    expect(isStale(client, keys.other)).toBe(false);
    expect(isStale(client, keys.otherHistory)).toBe(false);
  });

  it('puts the answer in the cache even for a Feature whose page was never read', async () => {
    serveChange();
    const client = createTestClient();
    const { result } = renderChange(client);

    await act(() => result.current.mutateAsync(change()));

    expect(
      client.getQueryData(featureQueryOptions('dark-mode').queryKey),
    ).toEqual(AFTER);
  });

  it('says in a toast, with the name of the stage, that it was changed, when nothing was noticed', async () => {
    serveChange();
    const { client } = filledClient();
    const { result } = renderChange(client);

    await act(() => result.current.mutateAsync(change()));

    expect(toast.success).toHaveBeenCalledWith(
      'Stage changed to Generally available',
    );
  });

  it('says nothing in a toast when something was noticed: the dialog that asked shows it', async () => {
    serveChange([GA_WITHOUT_CARRIER]);
    const { client, keys } = filledClient();
    const { result } = renderChange(client);

    const answer = await act(() => result.current.mutateAsync(change()));

    expect(answer.warnings).toEqual([GA_WITHOUT_CARRIER]);
    expect(toast.success).not.toHaveBeenCalled();
    // The cache is brought up to date all the same: the Feature did move.
    expect(client.getQueryData(keys.one)).toEqual(AFTER);
    expect(isStale(client, keys.list)).toBe(true);
  });

  it('refreshes what shows the Feature before it says it is done', async () => {
    serveChange();
    const { client } = filledClient();
    let finish!: () => void;
    const refreshed = new Promise<void>((resolve) => {
      finish = resolve;
    });
    vi.spyOn(client, 'invalidateQueries').mockImplementation(() => refreshed);
    const { result } = renderChange(client);

    let done = false;
    const sent = result.current.mutateAsync(change()).then(() => {
      done = true;
    });
    await waitFor(() =>
      expect(client.invalidateQueries).toHaveBeenCalledTimes(2),
    );

    expect(done).toBe(false);
    expect(toast.success).not.toHaveBeenCalled();
    finish();
    await sent;
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it('changes nothing in the cache when the API refuses', async () => {
    server.use(
      handleChangeFeatureStage(() =>
        HttpResponse.json(
          {
            code: 'ChangeFeatureStage.AlreadyInStage',
            detail: 'no',
            status: 409,
          },
          { status: 409 },
        ),
      ),
    );
    const { client, keys } = filledClient();
    const { result } = renderChange(client);

    await act(async () => {
      await result.current.mutateAsync(change()).catch(() => undefined);
    });

    expect(client.getQueryData(keys.one)).toEqual(BEFORE);
    expect(isStale(client, keys.list)).toBe(false);
    expect(isStale(client, keys.history)).toBe(false);
    expect(toast.success).not.toHaveBeenCalled();
  });
});
