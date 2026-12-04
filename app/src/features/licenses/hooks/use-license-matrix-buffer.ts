import { useStore } from '@tanstack/react-store';
import { useEffect, useMemo, useState } from 'react';
import { useCanPerform } from '@/domains/billing';
import { useAiAccess } from '@/domains/ai-credits';
import { type DropsGuardedState, useDirtyGuard } from '@/hooks/use-dirty-guard';
import {
  createLicenseMatrixBufferStore,
  selectMatrixEditCount,
  selectMatrixEditedVersionCount,
} from '../store';

/**
 * The navigations that drop the matrix's unsaved changes: another page, or
 * the List tab. Another version picked, differences only or the search keep
 * them, as the matrix stays mounted.
 */
export const leavesLicenseMatrix: DropsGuardedState = (current, next) =>
  current.pathname !== next.pathname ||
  (next.search as { view?: unknown } | undefined)?.view !== 'matrix';

/**
 * The buffer of the matrix's unsaved changes, the guard that keeps them, and
 * what the session may edit. One per mounted matrix.
 *
 * What a save needs is here: `store` with the selectors of `../store`
 * (`selectMatrixEdits` lists every edit, with its destination and what the
 * matrix had loaded), and `actions` to drop the edits of a saved version
 * (`discardVersion`) or move them onto the draft a save made (`moveToDraft`).
 */
export function useLicenseMatrixBuffer() {
  const [buffer] = useState(createLicenseMatrixBufferStore);
  const count = useStore(buffer.store, selectMatrixEditCount);
  const versionCount = useStore(buffer.store, selectMatrixEditedVersionCount);
  const guard = useDirtyGuard({ drops: leavesLicenseMatrix });
  const mayUpdate = useCanPerform('license.update');
  const mayCreateVersion = useCanPerform('license.createVersion');
  const { available: aiAvailable } = useAiAccess();

  // The guard keeps its own flag, which its blocker reads synchronously: it
  // follows the buffer, the one source of what is unsaved.
  const { setDirty } = guard;
  useEffect(() => setDirty(count > 0), [count, setDirty]);

  // What every cell reads, stable while the session's rights are: a new edit
  // draws the cell that reads it from the store, not every cell of the grid.
  const editing = useMemo(
    () => ({
      actions: buffer.actions,
      aiAvailable,
      mayCreateVersion,
      mayUpdate,
      store: buffer.store,
    }),
    [aiAvailable, buffer, mayCreateVersion, mayUpdate],
  );

  return { ...editing, count, editing, guard, versionCount };
}

export type LicenseMatrixBuffer = ReturnType<typeof useLicenseMatrixBuffer>;
