import type {
  MatrixDraftCopy,
  MatrixEdit,
  MatrixNoteEdit,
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
import {
  EMPTY_NOTE,
  type MatrixNote,
  type MatrixNoteMap,
  sameNote,
} from './license-matrix-notes.utils';
import type {
  MatrixColumnPlan,
  MatrixVersionState,
} from './license-matrix-save.types';

const editableCell = (
  cell: ReturnType<typeof cellOfGrants>,
): MatrixEditValue | undefined =>
  cell && cell.kind !== 'combined' ? cell : undefined;

/**
 * A cell whose saved value is no longer the one the matrix had loaded, or the
 * review showed. "Reload" drops `drops`, the buffer's edits behind it, or
 * `edit` itself when it is one.
 */
export type MatrixConflict = {
  drops?: readonly MatrixEdit[];
  edit: MatrixEdit;
  now: MatrixEditValue;
};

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

/** A cell whose saved note is no longer the one the matrix had loaded, or the review showed. */
export type MatrixNoteConflict = {
  drops?: readonly MatrixNoteEdit[];
  edit: MatrixNoteEdit;
  now: MatrixNote;
};

/**
 * The notes changed on the server since the matrix read them, as the grants'
 * are: an edit's note compared with what the version holds now. A version
 * deleted since is the review's to say, not a conflict. Nor is a note that
 * already reads what the edit writes: a grant a failed save wrote cleared its
 * cell's mark on the server, as the notes' write was to, and the next save has
 * nothing of anyone's to overwrite there.
 */
export function findNoteConflicts(
  notes: readonly MatrixNoteEdit[],
  fresh: ReadonlyMap<string, MatrixNoteMap>,
): MatrixNoteConflict[] {
  return notes.flatMap((edit) => {
    const held = fresh.get(edit.versionSlug);
    if (!held) return [];
    const now = held.get(edit.entitlementSlug) ?? EMPTY_NOTE;
    return sameNote(now, edit.before) || sameNote(now, edit.after)
      ? []
      : [{ edit, now }];
  });
}

/** One key per note conflict and per note found. */
export const matrixNoteConflictKey = ({ edit, now }: MatrixNoteConflict) =>
  `note:${edit.versionSlug}:${edit.entitlementSlug}:${now.toDecide}:${now.note}`;

/** The version a plan writes on, as read now: the base of a new draft, which does not exist yet. */
function writtenOn(
  plan: MatrixColumnPlan,
  fresh: ReadonlyMap<string, MatrixVersionState>,
) {
  const slug = plan.create ? plan.sourceSlug : plan.targetSlug;
  const held = slug ? fresh.get(slug) : undefined;
  return slug && held && !held.gone ? { held, slug } : undefined;
}

/**
 * The cells that moved on the server since the review showed what saving
 * writes: each planned change of `reviewed`, the plans the review showed,
 * compared with what the version the plan writes on holds now, the family's
 * draft a published column continues included. The edits are compared with
 * the version they were made on apart (`findMatrixConflicts`); this is what
 * lets "Overwrite and save" write over exactly what the review listed. A
 * cell that now holds what the plan writes is no conflict, and a new draft's
 * notes, taken from its base as it is read when the save starts, write over
 * nobody's.
 */
export function findPlanConflicts(
  reviewed: readonly MatrixColumnPlan[],
  fresh: ReadonlyMap<string, MatrixVersionState>,
  catalogue: MatrixCatalogue,
): { conflicts: MatrixConflict[]; noteConflicts: MatrixNoteConflict[] } {
  const conflicts: MatrixConflict[] = [];
  const noteConflicts: MatrixNoteConflict[] = [];
  for (const plan of reviewed) {
    const on = plan.blocked ? undefined : writtenOn(plan, fresh);
    if (!on) continue;
    const cell = {
      familyKey: plan.familyKey,
      versionSlug: on.slug,
    };
    for (const { after, before, entitlementSlug } of plan.changes) {
      const now = editableCell(
        cellOfGrants(catalogue, on.held.grants, entitlementSlug),
      );
      if (!now || sameMatrixValue(now, before) || sameMatrixValue(now, after)) {
        continue;
      }
      conflicts.push({
        drops: plan.edits.filter(
          (edit) => edit.entitlementSlug === entitlementSlug,
        ),
        edit: {
          ...cell,
          after,
          before,
          destination: 'version',
          entitlementSlug,
        },
        now,
      });
    }
    if (plan.create) continue;
    for (const { after, before, entitlementSlug } of plan.notes.changes) {
      const now = on.held.notes.get(entitlementSlug) ?? EMPTY_NOTE;
      if (sameNote(now, before) || sameNote(now, after)) continue;
      noteConflicts.push({
        drops: plan.notes.moved.filter(
          (edit) => edit.entitlementSlug === entitlementSlug,
        ),
        edit: { ...cell, after, before, entitlementSlug },
        now,
      });
    }
  }
  return { conflicts, noteConflicts };
}

/** Conflicts found twice, by the edits and by the plans, listed once. */
export function uniqueConflicts<T extends MatrixConflict | MatrixNoteConflict>(
  conflicts: readonly T[],
  key: (conflict: T) => string,
): T[] {
  const seen = new Set<string>();
  return conflicts.filter((conflict) => {
    const id = key(conflict);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
