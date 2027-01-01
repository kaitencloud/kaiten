import type { QueryClient } from '@tanstack/react-query';
import { listFeaturesQueryKey } from '@/api-client/@tanstack/react-query.gen';
import type { FeaturesLinkedQuery } from '@/lib/api/all-pages-query-options';

// The ids the generated client keys its reads of a Feature's links and history under. A key made of
// the id alone is the prefix of every read of that operation, whichever Feature it was for.
const LINKED_FLAGS_ID = 'listFeatureLinkedFlags';
const LINKED_ENTITLEMENTS_ID = 'listFeatureLinkedEntitlements';
const HISTORY_ID = 'listFeatureHistory';

const readsOf = (id: string) => ({ queryKey: [{ _id: id }] });

/**
 * After a flag or an entitlement is deleted: the facts the deletion wrote on the Features it was
 * linked to. Its links end with it, and each Feature that held one gets an entry in its history.
 * Which Features those are is not known here, so the links and the history of every Feature read
 * are marked stale (a page that is open reads them again, one that is not does when it opens), and
 * the lists of Features narrowed by the object are read again at once, whether or not one is on
 * screen: the page that shows them is not the page the deletion was made from.
 */
export async function invalidateFeaturesOfDeletedObject(
  queryClient: QueryClient,
  deleted: FeaturesLinkedQuery,
) {
  await Promise.all([
    queryClient.invalidateQueries({
      queryKey: listFeaturesQueryKey({ query: deleted }),
      refetchType: 'all',
    }),
    queryClient.invalidateQueries(
      readsOf('flag' in deleted ? LINKED_FLAGS_ID : LINKED_ENTITLEMENTS_ID),
    ),
    queryClient.invalidateQueries(readsOf(HISTORY_ID)),
  ]);
}
