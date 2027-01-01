import { useQuery } from '@tanstack/react-query';
import type { FeatureFlag, FeatureFlagLink } from '@/api-client';
import { featureLinkedFlagsQueryOptions } from '../queries';

/** Where the read of the link of a Feature to one flag stands. */
type FlagLinkOfFeature = {
  /** What the failed read threw, for the state `failed`. */
  error: unknown;
  /**
   * The live link to the flag, in the state `ready`. There may be none for a moment: the Features
   * of the flag and the links of the Feature are two reads, which can be of two ages.
   */
  link: FeatureFlagLink | undefined;
  /** Asks again after a failure. */
  retry: () => void;
  state: 'failed' | 'loading' | 'ready';
};

/**
 * The live link a Feature has to one flag, for the page of that flag: it says the role of the link,
 * which the Feature itself does not carry. It is read from the links of the Feature, under the key
 * the page of the Feature reads them by, so that one write refreshes both. The link is matched by
 * the id of the flag, which a rename leaves as it is.
 */
export function useFlagLinkOfFeature(
  featureSlug: string,
  flag: Pick<FeatureFlag, 'id'>,
): FlagLinkOfFeature {
  const { data, error, isError, refetch } = useQuery({
    ...featureLinkedFlagsQueryOptions(featureSlug),
    retry: false,
  });
  const link = data?.find(
    (held) => held.endedAt === null && held.flag.id === flag.id,
  );
  const retry = () => void refetch();

  if (data) {
    return { error: null, link, retry, state: 'ready' };
  }

  return { error, link, retry, state: isError ? 'failed' : 'loading' };
}
