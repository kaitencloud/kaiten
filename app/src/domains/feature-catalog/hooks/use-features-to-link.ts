import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { Feature } from '@/api-client';
import { allFeaturesOptions } from '@/lib/api/all-pages-query-options';

/** What a dialog that picks a Feature knows of the Features of the organization. */
type FeaturesToLink = {
  /** What the failed read threw, when there is nothing to show for it. */
  error: unknown;
  /** The Features that are not archived, once they are read. */
  features: readonly Feature[] | undefined;
  isError: boolean;
  /** The organization has no Feature at all, the archived ones included. */
  noneAtAll: boolean;
  /** Asks again after a failure. */
  retry: () => void;
};

/**
 * The Features a flag, an entitlement or a Release can be linked to from its own page: every Feature of the
 * organization but the archived ones, read whole under the key of the list of Features. A screen
 * asks for them only once a person opens the dialog that picks one.
 */
export function useFeaturesToLink(): FeaturesToLink {
  const { data, error, isError, refetch } = useQuery({
    ...allFeaturesOptions(),
    retry: false,
  });
  const features = useMemo(
    () => data?.items.filter((feature) => feature.stage !== 'ARCHIVED'),
    [data],
  );

  return {
    error,
    features,
    isError: isError && data === undefined,
    noneAtAll: data?.items.length === 0,
    retry: () => void refetch(),
  };
}
