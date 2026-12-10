import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import type { Addon, AddonChanges } from '@/api-client';
import {
  getAddonFamilyQueryKey,
  updateAddonFamilyMutation,
} from '@/api-client/@tanstack/react-query.gen';
import {
  invalidateAddonDetails,
  invalidateAddonQueries,
  saveAddonOnFresh,
} from '../queries';
import { addonToChangesBody } from '../schemas';
import type { AddonIncreaseBilling } from '../types';

/** The members of a version that its page edits in place. */
export type AddonFieldChanges = Partial<
  Pick<AddonChanges, 'description' | 'maxQuantity' | 'name' | 'versionName'>
>;

export type SaveAddonFields = (changes: AddonFieldChanges) => Promise<void>;

export type SaveAddonIncreaseBilling = (
  increaseBilling: AddonIncreaseBilling,
) => Promise<void>;

/**
 * Saves what is edited in place on the page of a version. Neither write toasts:
 * the editor that called it says the change was saved, or why it was not.
 *
 * - The name, the description, the version name and the most an instance can
 *   hold are the version's. The update replaces the version as a whole, default
 *   flag included, so it goes through `saveAddonOnFresh`: the version is read
 *   again and only what `changes` holds is put on top of it. A default moved to
 *   another version, or a description saved from another tab, stays.
 * - How a mid-period increase is billed is the family's: a PATCH of the family
 *   that sends that member alone, and every version of the family carries it.
 */
export function useSaveAddonFields(addon: Addon) {
  const queryClient = useQueryClient();
  const { mutateAsync: update } = useMutation({
    mutationFn: saveAddonOnFresh,
    onSuccess: () => invalidateAddonQueries(queryClient, addon.slug),
  });
  const { mutateAsync: updateFamily } = useMutation({
    ...updateAddonFamilyMutation(),
    // Every version of the family carries the setting: each one's detail is stale.
    onSuccess: async (_family, { path }) => {
      await Promise.all([
        invalidateAddonQueries(queryClient),
        invalidateAddonDetails(queryClient),
        queryClient.invalidateQueries({
          queryKey: getAddonFamilyQueryKey({
            path: { familySlug: path.familySlug },
          }),
        }),
      ]);
    },
  });

  const saveFields = useCallback<SaveAddonFields>(
    async (changes) => {
      // The version as the page shows it builds both bodies, so they differ by
      // `changes` only.
      const opened = addonToChangesBody(addon, addon.isDefault);

      await update({
        addonSlug: addon.slug,
        edited: { ...opened, ...changes },
        opened,
      });
    },
    [addon, update],
  );

  const saveIncreaseBilling = useCallback<SaveAddonIncreaseBilling>(
    async (increaseBilling) => {
      await updateFamily({
        body: { increaseBilling },
        path: { familySlug: addon.familySlug },
      });
    },
    [addon.familySlug, updateFamily],
  );

  return { saveFields, saveIncreaseBilling };
}
