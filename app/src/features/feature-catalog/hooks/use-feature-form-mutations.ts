import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { createFeatureMutation } from '@/api-client/@tanstack/react-query.gen';
import { invalidateFeatureLists } from '@/domains/feature-catalog';

/**
 * The write of the form of a Feature, a creation. It refreshes the lists before it says it
 * is done, so that the page it leads to is not drawn from what the write replaced.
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

  return { createMutation };
}
