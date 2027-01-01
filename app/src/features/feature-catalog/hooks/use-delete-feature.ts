import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { deleteFeatureMutation } from '@/api-client/@tanstack/react-query.gen';
import { getProblemCode } from '@/domains/billing';
import {
  invalidateFeatureLists,
  invalidateFeatureQueries,
} from '@/domains/feature-catalog';
import { useSingleFlightMutate } from '@/hooks/use-single-flight';
import { getApiErrorMessage } from '@/lib/errors';
import { forgetDeletedFeatureQueries } from '../queries';

const NOT_FOUND = 'DeleteFeature.NotFound';

/**
 * Deletes a Feature that never left Planned, from its page or from its row, and goes to the
 * list. A refusal, 409 `DeleteFeature.LeftPlanned` when the Feature was moved meanwhile, is
 * said in a toast in the API's words and the Feature is read again, so that what offered the
 * delete offers to archive it. A 404, the Feature having been deleted elsewhere, is said the
 * same way and leaves as a delete does, since the Feature is gone all the same. It is not
 * optimistic. On success the lists are read again (those that no screen observes too), the
 * list is where the person is left, and the page of the Feature and its history are forgotten
 * last: the page observes them, and dropping the queries under it reads them again, which is
 * a 404. The request is sent once, however many times it is asked for.
 */
export function useDeleteFeature(featureSlug: string) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  async function leave() {
    await invalidateFeatureLists(queryClient);
    await navigate({ to: '/catalog/features' });
    forgetDeletedFeatureQueries(queryClient, featureSlug);
  }

  const mutation = useMutation({
    ...deleteFeatureMutation(),
    onError: async (error) => {
      toast.error(getApiErrorMessage(error));
      if (getProblemCode(error) === NOT_FOUND) {
        await leave();

        return;
      }
      void invalidateFeatureQueries(queryClient, featureSlug);
    },
    onSuccess: async () => {
      toast.success(t('Pages.Features.Delete.success'));
      await leave();
    },
  });
  const send = useSingleFlightMutate(mutation.mutateAsync);

  return {
    isPending: mutation.isPending,
    remove: () => send({ path: { featureSlug } }),
  };
}
