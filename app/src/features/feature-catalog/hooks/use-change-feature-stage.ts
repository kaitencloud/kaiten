import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { changeFeatureStageMutation } from '@/api-client/@tanstack/react-query.gen';
import { FEATURE_STAGE_LABEL_KEYS } from '@/domains/feature-catalog';
import {
  featureQueryOptions,
  invalidateFeatureHistory,
  invalidateFeatureLists,
} from '../queries';

/**
 * The change of a Feature's stage. The answer is the Feature after the move, so it goes into
 * the cache of its page as it is, with no read of it; the lists show the new stage and the
 * history has a new entry, so both are read again before the change says it is done, so that
 * nothing drawn after it is what it replaced. A change that raised no warning is said in a
 * toast. One that did is not: the dialog that asked shows the result with its warnings, and
 * stays until it is told it is done.
 */
export function useChangeFeatureStage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  return useMutation({
    ...changeFeatureStageMutation(),
    onSuccess: async ({ feature, warnings }, { body, path }) => {
      queryClient.setQueryData(
        featureQueryOptions(path.featureSlug).queryKey,
        feature,
      );
      await Promise.all([
        invalidateFeatureLists(queryClient),
        invalidateFeatureHistory(queryClient, path.featureSlug),
      ]);
      if (warnings.length === 0) {
        toast.success(
          t('Pages.Features.Stage.success', {
            stage: t(FEATURE_STAGE_LABEL_KEYS[body.stage]),
          }),
        );
      }
    },
  });
}
