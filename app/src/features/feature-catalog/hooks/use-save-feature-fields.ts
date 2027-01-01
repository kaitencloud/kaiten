import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import type { Feature, FeatureWritable } from '@/api-client';
import { invalidateFeatureQueries } from '@/domains/feature-catalog';
import { saveFeatureOnFresh } from '../queries';
import { featureToUpdateBody } from '../schemas';

/** What a field of the page changes: a member of the update, or its absence (`undefined`). */
export type FeatureFieldChanges = Partial<
  Pick<FeatureWritable, 'description' | 'name' | 'tags' | 'target'>
>;

export type SaveFeatureFields = (changes: FeatureFieldChanges) => Promise<void>;

/**
 * Saves a member of a Feature edited in place on its page: its name, its description, its
 * tags or its target. The update replaces the Feature as a whole, so the body restates it
 * (`featureToUpdateBody`) and is sent on the Feature read again (`saveFeatureOnFresh`): only
 * what `changes` holds is put on top of it, and a tag another tab added stays. A member set
 * to `undefined` is removed, which is how a description or a target is taken away. A
 * Feature deleted meanwhile is refused by the read, and nothing is written.
 *
 * It refreshes the lists, the page and the timeline (a change of target is an entry of it),
 * and toasts nothing: the editor that called it says the change was saved, or why it was not.
 */
export function useSaveFeatureFields(feature: Feature): SaveFeatureFields {
  const queryClient = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: saveFeatureOnFresh,
    onSuccess: (_saved, { featureSlug }) =>
      invalidateFeatureQueries(queryClient, featureSlug),
  });

  return useCallback(
    async (changes) => {
      // The Feature as the page shows it builds both bodies, so they differ by `changes` only.
      const opened = featureToUpdateBody(feature);

      await mutateAsync({
        edited: { ...opened, ...changes },
        featureSlug: feature.slug,
        opened,
      });
    },
    [feature, mutateAsync],
  );
}
