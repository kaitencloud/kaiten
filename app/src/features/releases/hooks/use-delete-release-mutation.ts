import { useMutation } from '@tanstack/react-query';
import { useRouteContext } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { PageRelease } from '@/api-client';
import {
  deleteReleaseMutation,
  listReleasesQueryKey,
} from '@/api-client/@tanstack/react-query.gen';
import { getProblemCode } from '@/domains/billing';
import { invalidateFeaturesOfDeletedObject } from '@/domains/feature-catalog';
import { isProblemCode } from '@/lib/errors';
import {
  forgetDeletedReleaseQueries,
  invalidateReleaseQueries,
} from '../queries';
import type { Release } from '../types';

/** Whether a deletion was refused because somebody else deleted the release first. */
export const isReleaseAlreadyDeleted = (error: unknown) =>
  isProblemCode(getProblemCode(error), 'DeleteRelease.NotFound');

/**
 * Deletes a release, from its page or from its row. The release is the one the request is sent
 * for, to the end: its slug is the variable of the mutation and its version is read as the
 * request starts, since the caller can show another release by the time the answer comes. A
 * release that somebody else deleted first is gone all the same, so it ends as a deletion does.
 */
export function useDeleteReleaseMutation(
  release: Pick<Release, 'slug' | 'version'>,
) {
  const { t } = useTranslation();
  const { queryClient } = useRouteContext({ from: '__root__' });

  // The links of a release to Features end with it: what a Feature's page and the Features of the
  // release show is read again, and each Feature records the deletion.
  const refreshFeaturesThatNamed = (releaseSlug: string) =>
    void invalidateFeaturesOfDeletedObject(queryClient, {
      release: releaseSlug,
    });

  return useMutation({
    ...deleteReleaseMutation(),
    onMutate: async ({ path: { releaseSlug } }) => {
      await queryClient.cancelQueries({ queryKey: listReleasesQueryKey() });

      const previousReleases = queryClient.getQueryData(listReleasesQueryKey());

      queryClient.setQueryData<PageRelease | undefined>(
        listReleasesQueryKey(),
        (old) => {
          if (!old) {
            return old;
          }

          return {
            ...old,
            items: old.items.filter(
              (currentRelease) => currentRelease.slug !== releaseSlug,
            ),
          };
        },
      );

      return { previousReleases, version: release.version };
    },
    onError: (error, { path: { releaseSlug } }, context) => {
      if (isReleaseAlreadyDeleted(error)) {
        toast.error(
          t('Features.Releases.alreadyDeletedError', {
            version: context?.version,
          }),
        );
        refreshFeaturesThatNamed(releaseSlug);
        return;
      }
      if (context?.previousReleases) {
        queryClient.setQueryData(
          listReleasesQueryKey(),
          context.previousReleases,
        );
      }
      // The API keeps a release that was deployed, and says so by its code alone.
      toast.error(
        isProblemCode(getProblemCode(error), 'DeleteRelease.InUseConflict')
          ? t('Features.Releases.deleteDeployedError', {
              version: context?.version,
            })
          : t('Features.Releases.deleteError'),
      );
    },
    onSuccess: (_data, { path: { releaseSlug } }) => {
      toast.success(t('Features.Releases.Success.releaseDeleted'));
      refreshFeaturesThatNamed(releaseSlug);
    },
    onSettled: async (_data, error, { path: { releaseSlug } }) => {
      // A release that is still there is read again; one that is gone is not.
      if (error && !isReleaseAlreadyDeleted(error)) {
        await invalidateReleaseQueries(queryClient, releaseSlug);
        return;
      }
      await invalidateReleaseQueries(queryClient);
      // Dropped once the lists are read again: a page that showed it can have been left meanwhile,
      // and a release left in the cache would be drawn again by going back to its address.
      forgetDeletedReleaseQueries(queryClient, releaseSlug, 'inactive');
    },
  });
}
