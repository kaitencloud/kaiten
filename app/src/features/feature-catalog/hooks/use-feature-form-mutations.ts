import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { createFeatureMutation } from '@/api-client/@tanstack/react-query.gen';
import {
  invalidateFeatureLists,
  invalidateFeatureQueries,
  saveFeatureOnFresh,
} from '../queries';

/**
 * The two writes of the form of a Feature. Each refreshes what shows the Feature before it
 * says it is done, so that the page it leads to is not drawn from what the write replaced.
 * A creation refreshes the lists. An update goes through `saveFeatureOnFresh`, which reads
 * the Feature again and applies on it only what the form changed, and refreshes the lists,
 * the page and the timeline, a change of target being an entry of it.
 */
export function useFeatureFormMutations() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const createMutation = useMutation({
    ...createFeatureMutation(),
    onSuccess: async () => {
      await invalidateFeatureLists(queryClient);
      toast.success(t('Pages.Features.Mutation.Form.createSuccess'));
    },
  });

  const updateMutation = useMutation({
    mutationFn: saveFeatureOnFresh,
    onSuccess: async (_feature, { featureSlug }) => {
      await invalidateFeatureQueries(queryClient, featureSlug);
      toast.success(t('Pages.Features.Mutation.Form.updateSuccess'));
    },
  });

  return { createMutation, updateMutation };
}
