import {
  type MatrixNote,
  normalizeNote,
  sameNote,
} from '../utils/license-matrix-notes.utils';
import {
  restateHeldIn,
  withoutHeld,
  withVersionCells,
} from './license-matrix-buffer-index';

/**
 * One unsaved change of a cell's note: its text, its "to decide" mark, or
 * both. It sits beside the cell's grant edit (`MatrixEdit`), since the note is
 * written apart from the grant, by one request per version.
 *
 * Where it is written is known at the save, from the column's state: on a
 * draft, that draft; on a published or archived version, its text in place
 * (it changes nothing an instance sees), and a mark, which only a draft has,
 * on the draft the column's values go to.
 */
export type MatrixNoteEdit = {
  after: MatrixNote;
  /** What the matrix had loaded when the note was first changed. */
  before: MatrixNote;
  entitlementSlug: string;
  familyKey: string;
  versionSlug: string;
};

/** The note edits by version slug, then by entitlement slug. */
export type MatrixNoteEditIndex = ReadonlyMap<
  string,
  ReadonlyMap<string, MatrixNoteEdit>
>;

/** What a cell's editor sends for its note, with the note the matrix shows as saved. */
export type SetMatrixNoteInput = Omit<MatrixNoteEdit, 'after' | 'before'> & {
  loaded: MatrixNote;
  value: MatrixNote;
};

/** One cell of one version. */
export type MatrixCellRef = { entitlementSlug: string; versionSlug: string };

/** Sets a cell's note; one set back to what was loaded is no edit. */
export function setNoteIn(
  notes: MatrixNoteEditIndex,
  { loaded, value, ...cell }: SetMatrixNoteInput,
): MatrixNoteEditIndex {
  return withVersionCells(notes, cell.versionSlug, (cells) => {
    const before = cells.get(cell.entitlementSlug)?.before ?? loaded;
    const after = normalizeNote(value);
    if (sameNote(before, after)) cells.delete(cell.entitlementSlug);
    else cells.set(cell.entitlementSlug, { ...cell, after, before });
  });
}

/** Drops the note edits of some cells. */
export function withoutNotes(
  notes: MatrixNoteEditIndex,
  cells: readonly MatrixCellRef[],
): MatrixNoteEditIndex {
  let next = notes;
  for (const { entitlementSlug, versionSlug } of cells) {
    next = withVersionCells(next, versionSlug, (edits) =>
      edits.delete(entitlementSlug),
    );
  }
  return next;
}

/** Two note edits of a cell are one: the same note, from the same start. */
const sameNoteEdit = (a: MatrixNoteEdit, b: MatrixNoteEdit) =>
  sameNote(a.after, b.after) && sameNote(a.before, b.before);

/**
 * Drops the note edits a save carried, each only while its cell still holds
 * it: one changed since stays (`withoutHeld`).
 */
export const withoutNoteEdits = (
  notes: MatrixNoteEditIndex,
  edits: readonly MatrixNoteEdit[],
): MatrixNoteEditIndex => withoutHeld(notes, edits, sameNoteEdit);

/**
 * The note edits a save moves to the version it writes: `moved`, as the save
 * read them, go, and `edits`, one per note still to write, are set on
 * `toVersionSlug`, but never over a note set since (`restateHeldIn`).
 */
export const restateNotesIn = (
  notes: MatrixNoteEditIndex,
  moved: readonly MatrixNoteEdit[],
  toVersionSlug: string,
  edits: readonly MatrixNoteEdit[],
): MatrixNoteEditIndex =>
  restateHeldIn(notes, moved, toVersionSlug, edits, sameNoteEdit);
