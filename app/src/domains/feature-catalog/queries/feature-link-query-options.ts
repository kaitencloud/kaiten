import {
  listFeatureLinkedEntitlementsOptions,
  listFeatureLinkedFlagsOptions,
  listFeatureLinkedReleasesOptions,
} from '@/api-client/@tanstack/react-query.gen';

/**
 * The feature flags a Feature is linked to, the live links first and newest first. With
 * `includeEnded` the links that ended follow (unlinked, or the flag was deleted), which the card
 * shows when it is asked to. The list is an array the API does not page, so it is read as it is;
 * `includeEnded` is part of the key, so that the live links and the live and ended ones are two
 * reads that one invalidation reaches both of.
 */
export const featureLinkedFlagsQueryOptions = (
  featureSlug: string,
  includeEnded = false,
) =>
  listFeatureLinkedFlagsOptions({
    path: { featureSlug },
    query: { includeEnded },
  });

/** The entitlements a Feature is linked to, as `featureLinkedFlagsQueryOptions` reads the flags. */
export const featureLinkedEntitlementsQueryOptions = (
  featureSlug: string,
  includeEnded = false,
) =>
  listFeatureLinkedEntitlementsOptions({
    path: { featureSlug },
    query: { includeEnded },
  });

/**
 * The Releases named as carrying a Feature, as `featureLinkedFlagsQueryOptions` reads the flags:
 * the live entries first and, with `includeEnded`, the ended ones after them.
 */
export const featureLinkedReleasesQueryOptions = (
  featureSlug: string,
  includeEnded = false,
) =>
  listFeatureLinkedReleasesOptions({
    path: { featureSlug },
    query: { includeEnded },
  });
