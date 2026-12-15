import type { QueryClient } from '@tanstack/react-query';
import {
  getFeatureQueryKey,
  listFeatureHistoryQueryKey,
  listFeaturesQueryKey,
} from '@/api-client/@tanstack/react-query.gen';

/**
 * After a write that adds a Feature or changes how the lists read one: the lists of
 * Features, which hold the whole list under the generated key of the first page. They are read
 * again whether or not one is on screen (`refetchType: 'all'`): a write made from a page leaves
 * the list unobserved, and the list route's loader serves what the cache holds, so a list that
 * was only marked stale would be drawn with the Feature as it was, or still holding it after a
 * delete, until the read behind it landed.
 */
export async function invalidateFeatureLists(queryClient: QueryClient) {
  await queryClient.invalidateQueries({
    queryKey: listFeaturesQueryKey(),
    refetchType: 'all',
  });
}

/**
 * The history of one Feature, which a change of target and a change of stage each add an
 * entry to. The key is the prefix of the infinite key the timeline reads under, so it
 * reaches every page loaded.
 */
export async function invalidateFeatureHistory(
  queryClient: QueryClient,
  featureSlug: string,
) {
  await queryClient.invalidateQueries({
    queryKey: listFeatureHistoryQueryKey({ path: { featureSlug } }),
  });
}

/**
 * After a write to one Feature: the lists, its page, and its history.
 */
export async function invalidateFeatureQueries(
  queryClient: QueryClient,
  featureSlug: string,
) {
  await Promise.all([
    invalidateFeatureLists(queryClient),
    queryClient.invalidateQueries({
      queryKey: getFeatureQueryKey({ path: { featureSlug } }),
    }),
    invalidateFeatureHistory(queryClient, featureSlug),
  ]);
}

/**
 * After a delete: drops the page of the Feature and its history from the cache, rather than
 * marking them stale, since reading them again is a 404. Call it once nothing observes them,
 * that is after the page has been left: a query that still has an observer fetches the
 * deleted Feature again.
 */
export function forgetDeletedFeatureQueries(
  queryClient: QueryClient,
  featureSlug: string,
) {
  queryClient.removeQueries({
    queryKey: getFeatureQueryKey({ path: { featureSlug } }),
  });
  queryClient.removeQueries({
    queryKey: listFeatureHistoryQueryKey({ path: { featureSlug } }),
  });
}
