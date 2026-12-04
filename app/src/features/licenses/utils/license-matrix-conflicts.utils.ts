import type { MatrixEdit } from '../store/license-matrix-buffer-store';
import { matrixCellKey } from './license-matrix-cells.utils';
import {
  cellOfGrants,
  type MatrixCatalogue,
  type MatrixGrantMap,
} from './license-matrix-grants.utils';
import {
  type MatrixEditValue,
  sameMatrixValue,
} from './license-matrix-edit.utils';

/** A cell whose saved value is no longer the one the matrix had loaded. */
export type MatrixConflict = { edit: MatrixEdit; now: MatrixEditValue };

/**
 * The cells changed on the server since the matrix read them: what the save
 * reads again, compared with what each edit was made on. No write has a
 * precondition, so this narrows the race with another tab and does not
 * close it.
 */
export function findMatrixConflicts(
  edits: readonly MatrixEdit[],
  fresh: ReadonlyMap<string, MatrixGrantMap>,
  catalogue: MatrixCatalogue,
): MatrixConflict[] {
  return edits.flatMap((edit) => {
    const grants = fresh.get(edit.versionSlug);
    if (!grants) return [];
    const now = cellOfGrants(catalogue, grants, edit.entitlementSlug);
    if (!now || now.kind === 'combined') return [];
    return sameMatrixValue(now, edit.before) ? [] : [{ edit, now }];
  });
}

/** One key per conflict and per value found: a conflict seen once is not asked about again. */
export const matrixConflictKey = ({ edit, now }: MatrixConflict) =>
  `${edit.versionSlug}:${edit.entitlementSlug}:${matrixCellKey(now)}`;
