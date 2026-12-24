import type { QueryClient } from '@tanstack/react-query';
import {
  listFeatureHistoryQueryKey,
  listFeatureLinkedEntitlementsQueryKey,
  listFeatureLinkedFlagsQueryKey,
  listFeatureLinkedReleasesQueryKey,
  listFeaturesQueryKey,
} from '@/api-client/@tanstack/react-query.gen';
import type { FeaturesLinkedQuery } from '@/lib/api/all-pages-query-options';
import { linkedObjectOf } from '../logic/linked-object';

// A generated key asks for a Feature's slug. Only the id of the operation is taken from it, so
// which slug it is made with does not matter.
const ANY_FEATURE = { path: { featureSlug: '' } };

/** Every read of the operation a generated key was made for, whichever Feature it was for. */
const everyReadOf = ([{ _id }]: [{ _id: string }]) => ({
  queryKey: [{ _id }],
});

/** A key of the read of a Feature's links that names objects of the kind that was deleted. */
function linksKeyOf(deleted: FeaturesLinkedQuery) {
  switch (linkedObjectOf(deleted).kind) {
    case 'entitlement':
      return listFeatureLinkedEntitlementsQueryKey(ANY_FEATURE);
    case 'flag':
      return listFeatureLinkedFlagsQueryKey(ANY_FEATURE);
    case 'release':
      return listFeatureLinkedReleasesQueryKey(ANY_FEATURE);
  }
}

/**
 * After a flag, an entitlement or a Release is deleted: the facts the deletion wrote on the Features it was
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
    queryClient.invalidateQueries(everyReadOf(linksKeyOf(deleted))),
    queryClient.invalidateQueries(
      everyReadOf(listFeatureHistoryQueryKey(ANY_FEATURE)),
    ),
  ]);
}
