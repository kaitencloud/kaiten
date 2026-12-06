import { useStore } from '@tanstack/react-store';
import { useEffect, useMemo, useState } from 'react';
import { useCanPerform } from '@/domains/billing';
import { useAiAccess } from '@/domains/ai-credits';
import { type DropsGuardedState, useDirtyGuard } from '@/hooks/use-dirty-guard';
import {
  createLicenseMatrixBufferStore,
  type LicenseMatrixBufferStoreState,
  selectMatrixEditCount,
  selectMatrixPendingCopyCount,
} from '../store';

/**
 * The navigations that drop the matrix's unsaved changes: another page, or
 * the List tab. Another version picked, differences only or the search keep
 * them, as the matrix stays mounted.
 */
export const leavesLicenseMatrix: DropsGuardedState = (current, next) =>
  current.pathname !== next.pathname ||
  (next.search as { view?: unknown } | undefined)?.view !== 'matrix';

/** Whether the buffer holds an edit, or a draft a save left unfinished. */
const holdsUnsaved = (state: LicenseMatrixBufferStoreState) =>
  selectMatrixEditCount(state) > 0 || selectMatrixPendingCopyCount(state) > 0;

/**
 * The buffer of the matrix's unsaved changes, the guard that keeps them, and
 * what the session may edit. One per mounted matrix.
 *
 * What a save needs is here: `store` with the selectors of `../store`
 * (`selectMatrixEdits` lists every edit, with its destination and what the
 * matrix had loaded), and `actions`, with which the save restates the edits
 * of a column on the version it writes and drops each one once written.
 *
 * It reads no count: what shows one (the changes bar, the Discard question,
 * the export's line) reads it from `store`, so that an edit draws its cell and
 * those, never the matrix that holds the buffer. The matrix draws again only
 * when the buffer starts or stops holding something, for the guard.
 */
export function useLicenseMatrixBuffer() {
  const [buffer] = useState(createLicenseMatrixBufferStore);
  const unsaved = useStore(buffer.store, holdsUnsaved);
  const guard = useDirtyGuard({ drops: leavesLicenseMatrix });
  const mayUpdate = useCanPerform('license.update');
  const mayCreateVersion = useCanPerform('license.createVersion');
  const { available: aiAvailable } = useAiAccess();

  // The guard keeps its own flag, which its blocker reads synchronously: it
  // follows the buffer, the one source of what is unsaved. A copy of prices
  // a save left unfinished is unsaved too.
  const { setDirty } = guard;
  useEffect(() => setDirty(unsaved), [unsaved, setDirty]);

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

  return { ...editing, buffer, editing, guard };
}

export type LicenseMatrixBuffer = ReturnType<typeof useLicenseMatrixBuffer>;
