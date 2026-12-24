import type { QueryClient } from '@tanstack/react-query';
import {
  listFeatureLinkedEntitlementsQueryKey,
  listFeatureLinkedFlagsQueryKey,
  listFeatureLinkedReleasesQueryKey,
  listFeaturesQueryKey,
  listReleasesQueryKey,
} from '@/api-client/@tanstack/react-query.gen';
import { releaseManagementOverviewBaseQueryKey } from '@/domains/release-management';
import type { FeaturesLinkedQuery } from '@/lib/api/all-pages-query-options';
import { invalidateFeatureHistory } from './feature-query-invalidation';

/**
 * The feature flags a Feature is linked to, with the ended links and without. The key is the
 * prefix of both, so one call reaches the two reads.
 */
export async function invalidateFeatureLinkedFlags(
  queryClient: QueryClient,
  featureSlug: string,
) {
  await queryClient.invalidateQueries({
    queryKey: listFeatureLinkedFlagsQueryKey({ path: { featureSlug } }),
  });
}

/** The same for the entitlements a Feature is linked to. */
export async function invalidateFeatureLinkedEntitlements(
  queryClient: QueryClient,
  featureSlug: string,
) {
  await queryClient.invalidateQueries({
    queryKey: listFeatureLinkedEntitlementsQueryKey({ path: { featureSlug } }),
  });
}

/** The same for the Releases named as carrying a Feature. */
export async function invalidateFeatureLinkedReleases(
  queryClient: QueryClient,
  featureSlug: string,
) {
  await queryClient.invalidateQueries({
    queryKey: listFeatureLinkedReleasesQueryKey({ path: { featureSlug } }),
  });
}

/**
 * The lists of Features narrowed by one flag, one entitlement or one Release, which the page of
 * that object reads. Their key is that of the list with the filter added, so a key of the filter
 * matches the lists it narrows and no other, the whole list of Features included, which a link
 * does not change. They are read again whether or not one is on screen: the page that shows them
 * is not the page the write was made from.
 */
export async function invalidateFeaturesLinkedTo(
  queryClient: QueryClient,
  filter: FeaturesLinkedQuery,
) {
  await queryClient.invalidateQueries({
    queryKey: listFeaturesQueryKey({ query: filter }),
    refetchType: 'all',
  });
}

/**
 * After a write to the link of a Feature to a flag, a role included: the links of the Feature, its
 * history, which has a new entry, and the Features the flag serves. The Feature itself is left as
 * it is: a link changes nothing it shows, neither its stage, its target, nor when it was updated.
 */
export async function invalidateFlagLink(
  queryClient: QueryClient,
  featureSlug: string,
  flagSlug: string,
) {
  await Promise.all([
    invalidateFeatureLinkedFlags(queryClient, featureSlug),
    invalidateFeatureHistory(queryClient, featureSlug),
    invalidateFeaturesLinkedTo(queryClient, { flag: flagSlug }),
  ]);
}

/** The same for the link of a Feature to an entitlement. */
export async function invalidateEntitlementLink(
  queryClient: QueryClient,
  featureSlug: string,
  entitlementSlug: string,
) {
  await Promise.all([
    invalidateFeatureLinkedEntitlements(queryClient, featureSlug),
    invalidateFeatureHistory(queryClient, featureSlug),
    invalidateFeaturesLinkedTo(queryClient, { entitlement: entitlementSlug }),
  ]);
}

/**
 * After a Release was named as carrying a Feature, or withdrawn: the Releases of the Feature, its
 * history, which has a new entry, and the Features the Release is named for.
 */
export async function invalidateReleaseLink(
  queryClient: QueryClient,
  featureSlug: string,
  releaseSlug: string,
) {
  await Promise.all([
    invalidateFeatureLinkedReleases(queryClient, featureSlug),
    invalidateFeatureHistory(queryClient, featureSlug),
    invalidateFeaturesLinkedTo(queryClient, { release: releaseSlug }),
  ]);
}

/**
 * The Releases of the organization, read again after a refusal that says one of them is gone: the
 * list a link or a change of stage chooses from, so that it is no longer offered, and the list of
 * the releases' page, which is read through GraphQL, so that it is no longer listed.
 */
export async function invalidateReleaseChoices(queryClient: QueryClient) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: listReleasesQueryKey() }),
    queryClient.invalidateQueries({
      queryKey: releaseManagementOverviewBaseQueryKey,
    }),
  ]);
}
