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
 * `edit` itself when it is one, and `marks`.
 */
export type MatrixConflict = {
  drops?: readonly MatrixEdit[];
  edit: MatrixEdit;
  /**
   * The "to decide" marks behind the cell, when saving removes its grant for
   * one: the saved grant is only kept once they go too.
   */
  marks?: readonly MatrixNoteEdit[];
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

/** The items behind one cell, or nothing, so that "Reload" drops the cell itself. */
function behind<T extends { entitlementSlug: string }>(
  items: readonly T[],
  entitlementSlug: string,
): T[] | undefined {
  const found = items.filter(
    (item) => item.entitlementSlug === entitlementSlug,
  );
  return found.length > 0 ? found : undefined;
}

/**
 * The cells a new draft's plan lists that moved in its base since the review:
 * the draft is made from the base as it is read at the click.
 */
function movedInBase(
  plan: MatrixColumnPlan,
  fresh: ReadonlyMap<string, MatrixVersionState>,
  catalogue: MatrixCatalogue,
): MatrixConflict[] {
  const base = fresh.get(plan.sourceSlug);
  if (!base || base.gone) return [];
  return plan.changes.flatMap(({ after, before, entitlementSlug }) => {
    // A grant a mark removes is the new draft's, whatever the base holds.
    if (after.kind === 'toDecide') return [];
    const now = editableCell(
      cellOfGrants(catalogue, base.grants, entitlementSlug),
    );
    if (!now || sameMatrixValue(now, before) || sameMatrixValue(now, after)) {
      return [];
    }
    const edit: MatrixEdit = {
      after,
      before,
      destination: 'version',
      entitlementSlug,
      familyKey: plan.familyKey,
      versionSlug: plan.sourceSlug,
    };
    return [{ drops: behind(plan.edits, entitlementSlug), edit, now }];
  });
}

/**
 * The cells the plan built at the click writes on a version that exists, whose
 * value is no longer the one the review read there: each grant it sends, a
 * cell the review showed as unchanged included.
 */
function movedOnVersion(
  review: MatrixColumnPlan,
  plan: MatrixColumnPlan,
  catalogue: MatrixCatalogue,
): MatrixConflict[] {
  const versionSlug = plan.targetSlug ?? '';
  return plan.ops.flatMap(({ entitlementSlug }) => {
    const cell = (grants: MatrixGrantMap) =>
      editableCell(cellOfGrants(catalogue, grants, entitlementSlug));
    const read = cell(review.current);
    const now = cell(plan.current);
    const after = cell(plan.target);
    if (!read || !now || !after) return [];
    if (sameMatrixValue(read, now) || sameMatrixValue(now, after)) return [];
    const edit: MatrixEdit = {
      after,
      before: read,
      destination: 'version',
      entitlementSlug,
      familyKey: plan.familyKey,
      versionSlug,
    };
    // A grant removed for a mark: no grant edit may stand behind it.
    const marks = plan.notes.target.get(entitlementSlug)?.toDecide
      ? behind(
          plan.notes.moved.filter((note) => note.after.toDecide),
          entitlementSlug,
        )
      : undefined;
    return [
      {
        drops: behind(plan.edits, entitlementSlug),
        edit,
        ...(marks ? { marks } : {}),
        now,
      },
    ];
  });
}

/** The same for the notes the plan built at the click writes on that version. */
function notesMovedOnVersion(
  review: MatrixColumnPlan,
  plan: MatrixColumnPlan,
): MatrixNoteConflict[] {
  const versionSlug = plan.targetSlug ?? '';
  return plan.notes.entries.flatMap(({ entitlementSlug }) => {
    const read = review.notes.current.get(entitlementSlug) ?? EMPTY_NOTE;
    const now = plan.notes.current.get(entitlementSlug) ?? EMPTY_NOTE;
    const after = plan.notes.target.get(entitlementSlug) ?? EMPTY_NOTE;
    if (sameNote(read, now) || sameNote(now, after)) return [];
    return [
      {
        drops: behind(plan.notes.moved, entitlementSlug),
        edit: {
          after,
          before: read,
          entitlementSlug,
          familyKey: plan.familyKey,
          versionSlug,
        },
        now,
      },
    ];
  });
}

/** The plan of the review that writes on the same existing version as `plan`. */
const reviewedOn = (
  reviewed: readonly MatrixColumnPlan[],
  plan: MatrixColumnPlan,
) =>
  reviewed.find(
    (review) =>
      !review.create &&
      !review.blocked &&
      review.targetSlug === plan.targetSlug &&
      !!review.inPlace === !!plan.inPlace,
  );

/**
 * The cells that moved on the server since the review showed what saving
 * writes. On a version that exists, the family's draft a published column
 * continues included, every cell the plans built at the click (`replanned`)
 * write is compared with what the review read there, even one the review
 * listed as unchanged: "Overwrite and save" then writes over exactly what the
 * review listed. A new draft's listed cells are compared with its base. The
 * edits are compared with the version they were made on apart
 * (`findMatrixConflicts`). A cell that now holds what the plan writes is no
 * conflict, and a new draft's notes, taken from its base as it is read when
 * the save starts, write over nobody's. A version whose plan is not the
 * review's is `findMovedColumns`'s to say.
 */
export function findPlanConflicts(
  reviewed: readonly MatrixColumnPlan[],
  replanned: readonly MatrixColumnPlan[],
  fresh: ReadonlyMap<string, MatrixVersionState>,
  catalogue: MatrixCatalogue,
): { conflicts: MatrixConflict[]; noteConflicts: MatrixNoteConflict[] } {
  const conflicts: MatrixConflict[] = reviewed.flatMap((plan) =>
    plan.create && !plan.blocked ? movedInBase(plan, fresh, catalogue) : [],
  );
  const noteConflicts: MatrixNoteConflict[] = [];
  for (const plan of replanned) {
    if (plan.create || plan.blocked || !plan.targetSlug) continue;
    const review = reviewedOn(reviewed, plan);
    if (!review) continue;
    conflicts.push(...movedOnVersion(review, plan, catalogue));
    noteConflicts.push(...notesMovedOnVersion(review, plan));
  }
  return { conflicts, noteConflicts };
}

/** Where a plan writes its columns' values: nowhere when it is blocked or has nothing to write. */
function destinationOf(plan: MatrixColumnPlan) {
  if (plan.blocked) return undefined;
  if (plan.create) return `new:${plan.sourceSlug}`;
  return plan.targetSlug ? `version:${plan.targetSlug}` : undefined;
}

const destinations = (plans: readonly MatrixColumnPlan[]) =>
  new Map(
    plans
      .filter((plan) => !plan.inPlace)
      .flatMap((plan) =>
        plan.sources.map(({ slug }) => [slug, destinationOf(plan)] as const),
      ),
  );

/**
 * The columns whose values the plans built at the click write somewhere the
 * review did not show: the family's draft published or deleted between the
 * review and the click, so a new draft instead. Saving stops on them, and the
 * review shows where they go now. A column that now writes nothing (blocked)
 * is not one: the review says why.
 */
export function findMovedColumns(
  reviewed: readonly MatrixColumnPlan[],
  replanned: readonly MatrixColumnPlan[],
): string[] {
  const before = destinations(reviewed);
  return [...destinations(replanned)].flatMap(([slug, destination]) =>
    destination && destination !== before.get(slug) ? [slug] : [],
  );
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
