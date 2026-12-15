import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vite-plus/test';
import {
  getFeatureQueryKey,
  listFeatureHistoryInfiniteQueryKey,
  listFeaturesQueryKey,
} from '@/api-client/@tanstack/react-query.gen';
import { allFeaturesOptions } from '@/lib/api/all-pages-query-options';
import {
  forgetDeletedFeatureQueries,
  invalidateFeatureHistory,
  invalidateFeatureLists,
  invalidateFeatureQueries,
} from '../feature-query-invalidation';

// What a screen of the Features holds in the cache: the list under the key of its first
// page, one Feature, the history of that one under its infinite key, and the same of another.
function filledClient() {
  const client = new QueryClient();
  const list = allFeaturesOptions().queryKey;
  const one = getFeatureQueryKey({ path: { featureSlug: 'dark-mode' } });
  const other = getFeatureQueryKey({ path: { featureSlug: 'csv-export' } });
  const history = listFeatureHistoryInfiniteQueryKey({
    path: { featureSlug: 'dark-mode' },
    query: { limit: 50 },
  });
  const otherHistory = listFeatureHistoryInfiniteQueryKey({
    path: { featureSlug: 'csv-export' },
    query: { limit: 50 },
  });
  for (const key of [list, one, other, history, otherHistory]) {
    client.setQueryData(key, { hasMore: false, items: [] });
  }

  return { client, history, list, one, other, otherHistory };
}

const isStale = (client: QueryClient, key: readonly unknown[]) =>
  client.getQueryState(key)?.isInvalidated === true;

describe('after a write that adds a Feature', () => {
  it('marks the list stale, and nothing else', async () => {
    const { client, history, list, one, other, otherHistory } = filledClient();

    await invalidateFeatureLists(client);

    expect(isStale(client, list)).toBe(true);
    for (const key of [one, other, history, otherHistory]) {
      expect(isStale(client, key)).toBe(false);
    }
  });

  it('reaches the list under the key of the generated list, whatever it is read with', () => {
    const { client, list } = filledClient();

    expect(
      client.getQueryCache().findAll({ queryKey: listFeaturesQueryKey() }),
    ).toHaveLength(1);
    expect(client.getQueryState(list)).toBeDefined();
  });
});

describe('after a write to one Feature', () => {
  it('marks the lists, the page of the Feature and its history stale, and not another Feature’s', async () => {
    const { client, history, list, one, other, otherHistory } = filledClient();

    await invalidateFeatureQueries(client, 'dark-mode');

    for (const key of [list, one, history]) {
      expect(isStale(client, key)).toBe(true);
    }
    for (const key of [other, otherHistory]) {
      expect(isStale(client, key)).toBe(false);
    }
  });

  it('reaches the history whatever page size it was read with: its key is the prefix of the infinite one', async () => {
    const client = new QueryClient();
    const small = listFeatureHistoryInfiniteQueryKey({
      path: { featureSlug: 'dark-mode' },
      query: { limit: 10 },
    });
    const large = listFeatureHistoryInfiniteQueryKey({
      path: { featureSlug: 'dark-mode' },
      query: { limit: 200 },
    });
    client.setQueryData(small, { pageParams: [], pages: [] });
    client.setQueryData(large, { pageParams: [], pages: [] });

    await invalidateFeatureQueries(client, 'dark-mode');

    expect(isStale(client, small)).toBe(true);
    expect(isStale(client, large)).toBe(true);
  });
});

describe('after a change of stage, which adds an entry to the history', () => {
  it('marks the history of the Feature stale, whatever page size it was read with, and nothing else', async () => {
    const { client, history, list, one, other, otherHistory } = filledClient();

    await invalidateFeatureHistory(client, 'dark-mode');

    expect(isStale(client, history)).toBe(true);
    for (const key of [list, one, other, otherHistory]) {
      expect(isStale(client, key)).toBe(false);
    }
  });
});

describe('when the lists are invalidated while none is on screen', () => {
  it('reads the list again all the same, so that the list route does not draw it from the cache', async () => {
    const client = new QueryClient();
    const queryKey = allFeaturesOptions().queryKey;
    const queryFn = vi.fn().mockResolvedValue({ hasMore: false, items: [] });
    await client.fetchQuery({ queryFn, queryKey });
    expect(client.getQueryCache().find({ queryKey })?.getObserversCount()).toBe(
      0,
    );

    await invalidateFeatureLists(client);

    expect(queryFn).toHaveBeenCalledTimes(2);
  });

  it('asks for every stale list to be read again, not the ones on screen alone', async () => {
    const { client } = filledClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');

    await invalidateFeatureLists(client);

    expect(invalidate).toHaveBeenCalledWith({
      queryKey: listFeaturesQueryKey(),
      refetchType: 'all',
    });
  });
});

describe('after a Feature is deleted', () => {
  it('drops the page of the Feature and its history, whatever page size it was read with', () => {
    const { client, history, one } = filledClient();
    const other = listFeatureHistoryInfiniteQueryKey({
      path: { featureSlug: 'dark-mode' },
      query: { limit: 200 },
    });
    client.setQueryData(other, { pageParams: [], pages: [] });

    forgetDeletedFeatureQueries(client, 'dark-mode');

    expect(client.getQueryState(one)).toBeUndefined();
    expect(client.getQueryState(history)).toBeUndefined();
    expect(client.getQueryState(other)).toBeUndefined();
  });

  it('leaves the lists, which the delete marks stale, and another Feature alone', () => {
    const { client, list, other, otherHistory } = filledClient();

    forgetDeletedFeatureQueries(client, 'dark-mode');

    for (const key of [list, other, otherHistory]) {
      expect(client.getQueryState(key)).toBeDefined();
    }
  });
});
