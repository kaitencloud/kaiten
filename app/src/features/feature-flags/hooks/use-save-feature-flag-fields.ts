import { useMutation } from '@tanstack/react-query';
import { useRouteContext } from '@tanstack/react-router';
import { useCallback } from 'react';
import type { FeatureFlag } from '@/api-client';
import {
  mergeFeatureFlagIntoCache,
  revalidateFeatureFlagsListQuery,
  saveFeatureFlagOnFresh,
} from '../queries';
import type { FeatureFlagFormValues } from '../types';
import { getFeatureFlagFormInitialValues } from '../utils/feature-flag-form-values';

export type SaveFeatureFlagFields = (
  changes: Partial<FeatureFlagFormValues>,
) => Promise<void>;

/**
 * Saves fields of a flag edited in place on its page: the name in the header,
 * and the name, description, status and beta stage of the Overview tab. The
 * update replaces the flag as a whole, so it is sent on the flag read again
 * (`saveFeatureFlagOnFresh`): only what `changes` holds is changed, and the
 * rules and variants another tab saved are not taken back. It toasts nothing:
 * the editor that called it says the change was saved, or why it was not.
 */
export function useSaveFeatureFlagFields(
  featureFlag: FeatureFlag,
): SaveFeatureFlagFields {
  const { queryClient } = useRouteContext({ from: '__root__' });
  const { mutateAsync } = useMutation({
    mutationFn: saveFeatureFlagOnFresh,
    // What the update sent, merged with the flag as the API held it: the caches
    // are given that.
    onSuccess: (sent, variables) => {
      mergeFeatureFlagIntoCache(
        queryClient,
        { ...featureFlag, ...sent, slug: featureFlag.slug },
        variables.featureFlagSlug,
      );
      revalidateFeatureFlagsListQuery(queryClient);
    },
  });

  return useCallback(
    async (changes) => {
      const opened = getFeatureFlagFormInitialValues(featureFlag);

      await mutateAsync({
        edited: { ...opened, ...changes },
        featureFlagSlug: featureFlag.slug!,
        opened,
      });
    },
    [featureFlag, mutateAsync],
  );
}
