import { useCallback } from 'react';
import type { Entitlement, EntitlementWritable } from '@/api-client';
import { entitlementToUpdateBody } from '../utils/entitlement-writable';
import { useEntitlementFormMutations } from './use-entitlement-form-mutations';

export type SaveEntitlementFields = (
  changes: Partial<EntitlementWritable>,
) => Promise<void>;

/**
 * Saves fields of an entitlement edited in place on its page. The update
 * replaces the entitlement as a whole, so it is sent on the entitlement read
 * again: only what `changes` holds is changed (`saveEntitlementOnFresh`). Both
 * bodies come out of `entitlementToUpdateBody`, which restates what no screen
 * edits (the window, the threshold, the sources of a combined entitlement) and
 * drops a partial unit configuration. It toasts nothing: the editor that called
 * it says the change was saved, or why it was not.
 */
export function useSaveEntitlementFields(
  entitlement: Entitlement,
): SaveEntitlementFields {
  const {
    updateMutation: { mutateAsync },
  } = useEntitlementFormMutations();

  return useCallback(
    async (changes) => {
      await mutateAsync({
        edited: entitlementToUpdateBody(entitlement, changes),
        entitlementSlug: entitlement.slug!,
        opened: entitlementToUpdateBody(entitlement),
      });
    },
    [entitlement, mutateAsync],
  );
}
