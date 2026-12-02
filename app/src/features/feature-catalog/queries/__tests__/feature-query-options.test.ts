import { QueryClient } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { FeatureHistoryEntry } from '@/api-client';
import {
  getFeatureQueryKey,
  listFeatureHistoryQueryKey,
  listFeaturesQueryKey,
} from '@/api-client/@tanstack/react-query.gen';
import {
  handleGetFeature,
  handleListFeatureHistory,
} from '@/api-client/msw.gen';
import {
  buildFeature,
  buildFeatureHistoryEntry,
} from '../../../../../e2e/app/_support/fixtures';
import {
  FEATURE_HISTORY_PAGE_SIZE,
  featureHistoryQueryOptions,
  featureQueryOptions,
  featuresQueryOptions,
  startFeatureHistoryRead,
} from '../feature-query-options';

const entry = (id: string): FeatureHistoryEntry =>
  buildFeatureHistoryEntry({
    id,
    stage: { from: null, to: 'PLANNED' },
  });

describe('featuresQueryOptions', () => {
  it('is read under the generated key of the list, so that its invalidation reaches it', () => {
    const client = new QueryClient();
    client.setQueryData(featuresQueryOptions.queryKey, {
      hasMore: false,
      items: [],
    });

    expect(
      client.getQueryCache().findAll({ queryKey: listFeaturesQueryKey() }),
    ).toHaveLength(1);
  });
});

describe('featureQueryOptions', () => {
  it('reads one Feature by its slug, under the generated key of that Feature', async () => {
    const feature = buildFeature({ name: 'Dark mode', slug: 'dark-mode' });
    const asked: string[] = [];
    server.use(
      handleGetFeature(({ params }) => {
        asked.push(String(params.featureSlug));

        return HttpResponse.json(feature);
      }),
    );
    const options = featureQueryOptions('dark-mode');

    expect(options.queryKey).toEqual(
      getFeatureQueryKey({ path: { featureSlug: 'dark-mode' } }),
    );
    await expect(new QueryClient().fetchQuery(options)).resolves.toEqual(feature);
    expect(asked).toEqual(['dark-mode']);
  });

  it('keeps the Features apart', () => {
    expect(featureQueryOptions('dark-mode').queryKey).not.toEqual(
      featureQueryOptions('csv-export').queryKey,
    );
  });
});

describe('featureHistoryQueryOptions', () => {
  it('is an infinite read of one Feature under the generated infinite key, that the invalidation of its history reaches', () => {
    const options = featureHistoryQueryOptions('dark-mode');
    const client = new QueryClient();
    client.setQueryData(options.queryKey, { pageParams: [], pages: [] });

    expect(options.queryKey[0]).toMatchObject({
      _id: 'listFeatureHistory',
      _infinite: true,
      path: { featureSlug: 'dark-mode' },
      query: { limit: FEATURE_HISTORY_PAGE_SIZE },
    });
    expect(
      client.getQueryCache().findAll({
        queryKey: listFeatureHistoryQueryKey({
          path: { featureSlug: 'dark-mode' },
        }),
      }),
    ).toHaveLength(1);
    expect(
      client.getQueryCache().findAll({
        queryKey: listFeatureHistoryQueryKey({
          path: { featureSlug: 'csv-export' },
        }),
      }),
    ).toHaveLength(0);
  });

  it('asks for no cursor at first, and for the cursor each page gives while it says there is more', async () => {
    const asked: Array<{ cursor: string | null; limit: string | null }> = [];
    server.use(
      handleListFeatureHistory(({ request }) => {
        const query = new URL(request.url).searchParams;
        asked.push({ cursor: query.get('cursor'), limit: query.get('limit') });

        return HttpResponse.json(
          query.get('cursor') === 'c2'
            ? { hasMore: false, items: [entry('e3')] }
            : query.get('cursor') === 'c1'
              ? { hasMore: true, items: [entry('e2')], nextCursor: 'c2' }
              : { hasMore: true, items: [entry('e1')], nextCursor: 'c1' },
        );
      }),
    );
    const client = new QueryClient();
    const options = featureHistoryQueryOptions('dark-mode');

    const first = await client.fetchInfiniteQuery({ ...options, pages: 3 });

    expect(first.pages.map((page) => page.items.map(({ id }) => id))).toEqual([
      ['e1'],
      ['e2'],
      ['e3'],
    ]);
    expect(asked).toEqual([
      { cursor: null, limit: '50' },
      { cursor: 'c1', limit: '50' },
      { cursor: 'c2', limit: '50' },
    ]);
  });

  it('has no next page once the last one says there is no more, whatever cursor it carries', () => {
    const { getNextPageParam } = featureHistoryQueryOptions('dark-mode');
    const none = [] as unknown[];

    expect(
      getNextPageParam({ hasMore: true, items: [], nextCursor: 'c1' }, none as never, undefined, none as never),
    ).toBe('c1');
    expect(
      getNextPageParam({ hasMore: false, items: [], nextCursor: 'stale' }, none as never, undefined, none as never),
    ).toBeUndefined();
    expect(
      getNextPageParam({ hasMore: false, items: [] }, none as never, undefined, none as never),
    ).toBeUndefined();
  });

  it('is not read a second time behind the card that shows its refusal: no retry, none on mount', () => {
    const options = featureHistoryQueryOptions('dark-mode');

    expect(options.retry).toBe(false);
    expect(options.retryOnMount).toBe(false);
    expect(options.initialPageParam).toBeUndefined();
  });
});

describe('startFeatureHistoryRead', () => {
  const keyOf = (slug: string) => featureHistoryQueryOptions(slug).queryKey;
  // The read is over: the query holds its answer or its refusal.
  const settled = (client: QueryClient, slug: string) =>
    waitFor(() =>
      expect(client.getQueryState(keyOf(slug))?.fetchStatus).toBe('idle'),
    );

  function serveHistory(answer: () => Response) {
    const asked: string[] = [];
    server.use(
      handleListFeatureHistory(({ params }) => {
        asked.push(String(params.featureSlug));

        return answer();
      }),
    );

    return asked;
  }

  const refused = () => HttpResponse.json({ status: 503 }, { status: 503 });

  it.each(['enter', 'preload'] as const)(
    'starts the read of the first page when the page is reached by %s, which the cache then holds',
    async (cause) => {
      const asked = serveHistory(() =>
        HttpResponse.json({ hasMore: false, items: [entry('e1')] }),
      );
      const client = new QueryClient();

      startFeatureHistoryRead(client, 'dark-mode', cause);
      await settled(client, 'dark-mode');

      expect(asked).toEqual(['dark-mode']);
      expect(client.getQueryData(keyOf('dark-mode'))?.pages).toHaveLength(1);
    },
  );

  it('starts nothing when the address changed under the page that is shown, whatever the cache holds: nothing, a history gone stale, a first page that was refused', async () => {
    const answers = [
      () => HttpResponse.json({ hasMore: false, items: [entry('e1')] }),
      refused,
    ];
    for (const answer of answers) {
      const asked = serveHistory(answer);
      // Stale at once: a read that is started whenever the data is stale would start.
      const client = new QueryClient({
        defaultOptions: { queries: { staleTime: 0 } },
      });
      startFeatureHistoryRead(client, 'dark-mode', 'stay');
      expect(client.getQueryState(keyOf('dark-mode'))).toBeUndefined();
      startFeatureHistoryRead(client, 'dark-mode', 'enter');
      await settled(client, 'dark-mode');
      expect(asked).toEqual(['dark-mode']);

      startFeatureHistoryRead(client, 'dark-mode', 'stay');
      startFeatureHistoryRead(client, 'dark-mode', 'stay');

      // A read that was started is fetching at once.
      expect(client.isFetching({ queryKey: keyOf('dark-mode') })).toBe(0);
      expect(asked).toEqual(['dark-mode']);
    }
  });

  it('starts nothing when a link to a page whose history the cache holds is hovered, as the Edit link of the page that is shown is: a first page that was refused, a history gone stale', async () => {
    const answers = [
      () => HttpResponse.json({ hasMore: false, items: [entry('e1')] }),
      refused,
    ];
    for (const answer of answers) {
      const asked = serveHistory(answer);
      // Stale at once: a read that is started whenever the data is stale would start.
      const client = new QueryClient({
        defaultOptions: { queries: { staleTime: 0 } },
      });
      startFeatureHistoryRead(client, 'dark-mode', 'enter');
      await settled(client, 'dark-mode');
      expect(asked).toEqual(['dark-mode']);

      startFeatureHistoryRead(client, 'dark-mode', 'preload');

      // A read that was started is fetching at once.
      expect(client.isFetching({ queryKey: keyOf('dark-mode') })).toBe(0);
      expect(asked).toEqual(['dark-mode']);
    }
  });

  it('reads every page of a history that went stale when the page is entered, and none of them when a link to it is hovered', async () => {
    const asked: Array<string | null> = [];
    server.use(
      handleListFeatureHistory(({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor');
        asked.push(cursor);

        return HttpResponse.json(
          cursor === 'c1'
            ? { hasMore: false, items: [entry('e2')] }
            : { hasMore: true, items: [entry('e1')], nextCursor: 'c1' },
        );
      }),
    );
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: 0 } },
    });
    await client.fetchInfiniteQuery({
      ...featureHistoryQueryOptions('dark-mode'),
      pages: 2,
    });
    expect(asked).toEqual([null, 'c1']);

    startFeatureHistoryRead(client, 'dark-mode', 'preload');
    expect(client.isFetching({ queryKey: keyOf('dark-mode') })).toBe(0);

    startFeatureHistoryRead(client, 'dark-mode', 'enter');
    await settled(client, 'dark-mode');

    expect(asked).toEqual([null, 'c1', null, 'c1']);
    expect(client.getQueryData(keyOf('dark-mode'))?.pages).toHaveLength(2);
  });

  it('asks for a first page that was refused when the page is entered, which finds the history read', async () => {
    let answer = refused;
    const asked = serveHistory(() => answer());
    const client = new QueryClient();
    startFeatureHistoryRead(client, 'dark-mode', 'enter');
    await settled(client, 'dark-mode');
    expect(client.getQueryState(keyOf('dark-mode'))?.status).toBe('error');

    answer = () => HttpResponse.json({ hasMore: false, items: [entry('e1')] });
    startFeatureHistoryRead(client, 'dark-mode', 'enter');
    await waitFor(() =>
      expect(client.getQueryState(keyOf('dark-mode'))?.status).toBe('success'),
    );

    expect(asked).toEqual(['dark-mode', 'dark-mode']);
    expect(client.getQueryData(keyOf('dark-mode'))?.pages).toHaveLength(1);
  });

  it('leaves alone a read that is fresh and joins one that is on its way, when the page is entered', async () => {
    const asked = serveHistory(() =>
      HttpResponse.json({ hasMore: false, items: [entry('e1')] }),
    );
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: 30_000 } },
    });

    startFeatureHistoryRead(client, 'dark-mode', 'enter');
    startFeatureHistoryRead(client, 'dark-mode', 'preload');
    await settled(client, 'dark-mode');
    startFeatureHistoryRead(client, 'dark-mode', 'enter');

    expect(client.isFetching({ queryKey: keyOf('dark-mode') })).toBe(0);
    expect(asked).toEqual(['dark-mode']);
  });

  it('reads the history of each Feature once', async () => {
    const asked = serveHistory(() =>
      HttpResponse.json({ hasMore: false, items: [entry('e1')] }),
    );
    const client = new QueryClient();

    startFeatureHistoryRead(client, 'dark-mode', 'enter');
    startFeatureHistoryRead(client, 'csv-export', 'enter');
    await settled(client, 'dark-mode');
    await settled(client, 'csv-export');

    expect([...asked].sort()).toEqual(['csv-export', 'dark-mode']);
  });

  it('does not wait for the read, nor fail with it', async () => {
    serveHistory(() => HttpResponse.json({ status: 500 }, { status: 500 }));
    const client = new QueryClient();

    expect(startFeatureHistoryRead(client, 'dark-mode', 'enter')).toBeUndefined();
    await settled(client, 'dark-mode');

    expect(client.getQueryState(keyOf('dark-mode'))?.status).toBe('error');
  });
});
