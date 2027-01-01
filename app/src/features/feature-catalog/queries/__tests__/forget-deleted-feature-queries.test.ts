import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vite-plus/test';
import {
  getFeatureQueryKey,
  listFeatureHistoryInfiniteQueryKey,
} from '@/api-client/@tanstack/react-query.gen';
import { allFeaturesOptions } from '@/lib/api/all-pages-query-options';
import { forgetDeletedFeatureQueries } from '../forget-deleted-feature-queries';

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
