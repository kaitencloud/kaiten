import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { featureLinkedReleasesQueryOptions } from '@/domains/feature-catalog';

/**
 * The Releases a Feature is linked to that the card shows: the live ones, and the ones that
 * ended too when `includeEnded` is on. The read is the card's own, so that a refusal of it
 * leaves the rest of the page as it is, and it is not retried behind the card. Switching the
 * ended links on or off keeps the rows on screen until the other read answers, so the card does
 * not flash a skeleton.
 */
export function useFeatureReleaseLinks(
  featureSlug: string,
  includeEnded: boolean,
) {
  return useQuery({
    ...featureLinkedReleasesQueryOptions(featureSlug, includeEnded),
    placeholderData: keepPreviousData,
    retry: false,
  });
}
