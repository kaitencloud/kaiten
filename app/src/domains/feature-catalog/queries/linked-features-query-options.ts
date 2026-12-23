import { allFeaturesLinkedToOptions } from '@/lib/api/all-pages-query-options';

/**
 * The Features live linked to a feature flag, read whole. A flag serves one Feature at a
 * time, so there is one at most; the read is the list of Features narrowed by the flag's slug, which
 * answers an empty page for a slug no flag has. Its key is that of the list of Features with the
 * flag in it.
 */
export const featuresLinkedToFlagQueryOptions = (flagSlug: string) =>
  allFeaturesLinkedToOptions({ flag: flagSlug });

/** The Features live linked to an entitlement, read whole: any number of them. */
export const featuresLinkedToEntitlementQueryOptions = (
  entitlementSlug: string,
) => allFeaturesLinkedToOptions({ entitlement: entitlementSlug });

/** The Features a Release is named as carrying, by a live entry, read whole: any number of them. */
export const featuresLinkedToReleaseQueryOptions = (releaseSlug: string) =>
  allFeaturesLinkedToOptions({ release: releaseSlug });
