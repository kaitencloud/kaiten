import { useMutation } from '@tanstack/react-query';
import { useRouteContext } from '@tanstack/react-router';
import { useCallback } from 'react';
import type { DeploymentZone, DeploymentZoneWritable } from '@/api-client';
import {
  getDeploymentZoneBySlugQueryKey,
  listDeploymentZonesQueryKey,
} from '@/api-client/@tanstack/react-query.gen';
import { releaseManagementOverviewBaseQueryKey } from '@/domains/release-management';
import { saveDeploymentZoneOnFresh } from '../queries/deployment-zone-save';
import { deploymentZoneToUpdateBody } from '../utils/deployment-zone-update-body';

/** What the page of a zone edits in place: never its slug, never its release. */
export type DeploymentZoneFieldChanges = Partial<
  Pick<DeploymentZoneWritable, 'description' | 'metadata' | 'name' | 'type'>
>;

export type SaveDeploymentZoneFields = (
  changes: DeploymentZoneFieldChanges,
) => Promise<void>;

/**
 * Saves fields of a zone edited in place on its page. The update replaces the
 * zone as a whole, so it is sent on the zone read again: only what `changes`
 * holds is changed. The body restates the zone without its release, which a
 * deployment alone changes. It toasts nothing: the editor that called it says
 * the change was saved, or why it was not.
 */
export function useSaveDeploymentZoneFields(
  deploymentZone: DeploymentZone,
): SaveDeploymentZoneFields {
  const { queryClient } = useRouteContext({ from: '__root__' });
  const { mutateAsync } = useMutation({
    mutationFn: saveDeploymentZoneOnFresh,
    onSuccess: (_zone, { deploymentZoneSlug }) =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: listDeploymentZonesQueryKey(),
        }),
        // The page of the zone reads the zone by its slug, apart from the list.
        queryClient.invalidateQueries({
          queryKey: getDeploymentZoneBySlugQueryKey({
            path: { deploymentZoneSlug },
          }),
        }),
        queryClient.invalidateQueries({
          queryKey: releaseManagementOverviewBaseQueryKey,
        }),
      ]),
  });

  return useCallback(
    async (changes) => {
      const opened = deploymentZoneToUpdateBody(deploymentZone);

      await mutateAsync({
        deploymentZoneSlug: deploymentZone.slug!,
        edited: { ...opened, ...changes },
        opened,
      });
    },
    [deploymentZone, mutateAsync],
  );
}
