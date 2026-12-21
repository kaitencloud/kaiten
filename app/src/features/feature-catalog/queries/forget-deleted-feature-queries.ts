import type { QueryClient } from '@tanstack/react-query';
import {
  getFeatureQueryKey,
  listFeatureHistoryQueryKey,
} from '@/api-client/@tanstack/react-query.gen';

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
