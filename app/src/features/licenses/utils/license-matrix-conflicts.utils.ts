import type {
  MatrixDraftCopy,
  MatrixEdit,
} from '../store/license-matrix-buffer-store';
import { matrixCellKey } from './license-matrix-cells.utils';
import {
  cellOfGrants,
  copiedLeft,
  type MatrixCatalogue,
  type MatrixGrantMap,
} from './license-matrix-grants.utils';
import {
  type MatrixEditValue,
  sameMatrixValue,
} from './license-matrix-edit.utils';

const editableCell = (
  cell: ReturnType<typeof cellOfGrants>,
): MatrixEditValue | undefined =>
  cell && cell.kind !== 'combined' ? cell : undefined;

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

/**
 * The grants a draft a save left unfinished still had to copy, and that it
 * holds otherwise now: saved by someone else since. Saving writes the copy
 * over them, so they are conflicts as an edit's are; "Reload" drops them from
 * the copy (`revert`). One no cell shows is not written (`copiedLeft`).
 */
export function findCopyConflicts(
  copies: ReadonlyMap<string, MatrixDraftCopy>,
  fresh: ReadonlyMap<string, MatrixGrantMap>,
  catalogue: MatrixCatalogue,
): MatrixConflict[] {
  return [...copies].flatMap(([draftSlug, copy]) => {
    const held = fresh.get(draftSlug);
    if (!held) return [];
    return copiedLeft(copy.unmarked, held, catalogue).changed.flatMap(
      (entitlementSlug) => {
        const cell = (grants: MatrixGrantMap) =>
          editableCell(cellOfGrants(catalogue, grants, entitlementSlug));
        const before = cell(new Map());
        const after = cell(copy.unmarked);
        const now = cell(held);
        if (!before || !after || !now) return [];
        const edit: MatrixEdit = {
          after,
          before,
          destination: 'version',
          entitlementSlug,
          familyKey: copy.familyKey,
          versionSlug: draftSlug,
        };
        return [{ edit, now }];
      },
    );
  });
}

/** One key per conflict and per value found: a conflict seen once is not asked about again. */
export const matrixConflictKey = ({ edit, now }: MatrixConflict) =>
  `${edit.versionSlug}:${edit.entitlementSlug}:${matrixCellKey(now)}`;
