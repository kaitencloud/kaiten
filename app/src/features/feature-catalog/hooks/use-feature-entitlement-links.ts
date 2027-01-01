import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { featureLinkedEntitlementsQueryOptions } from '@/domains/feature-catalog';

/**
 * The links of a Feature to entitlements that the card shows: the live ones, and the ones that
 * ended too when `includeEnded` is on. The read is the card's own, so that a refusal of it
 * leaves the rest of the page as it is, and it is not retried behind the card. Switching the
 * ended links on or off keeps the rows on screen until the other read answers, so the card does
 * not flash a skeleton.
 */
export function useFeatureEntitlementLinks(
  featureSlug: string,
  includeEnded: boolean,
) {
  return useQuery({
    ...featureLinkedEntitlementsQueryOptions(featureSlug, includeEnded),
    placeholderData: keepPreviousData,
    retry: false,
  });
}
