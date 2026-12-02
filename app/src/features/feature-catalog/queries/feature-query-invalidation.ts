import type { QueryClient } from '@tanstack/react-query';
import {
  getFeatureQueryKey,
  listFeatureHistoryQueryKey,
  listFeaturesQueryKey,
} from '@/api-client/@tanstack/react-query.gen';

/**
 * After a write that adds a Feature or changes how the lists read one: the lists of
 * Features, which hold the whole list under the generated key of the first page.
 */
export async function invalidateFeatureLists(queryClient: QueryClient) {
  await queryClient.invalidateQueries({ queryKey: listFeaturesQueryKey() });
}

/**
 * After a write to one Feature: the lists, its page, and its history, which a change of
 * target and a change of stage each add an entry to. The key of the history is the
 * prefix of the infinite key the timeline reads under, so it reaches every page loaded.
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
    queryClient.invalidateQueries({
      queryKey: listFeatureHistoryQueryKey({ path: { featureSlug } }),
    }),
  ]);
}
